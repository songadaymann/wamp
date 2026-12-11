import { afterEach, describe, expect, it, vi } from 'vitest';
import { METRICS_ROOM_ID } from './shardMetricsRuntime';
import { presencePayload, PresenceServerHarness, sendPresence } from './presenceServer.testHarness';

let harness: PresenceServerHarness | null = null;
afterEach(() => {
  harness?.dispose();
  harness = null;
});

describe('shard heartbeats (F035)', () => {
  it('keeps multiplayer available if the initial metrics request fails', async () => {
    harness = new PresenceServerHarness({ env: { PARTYKIT_INTERNAL_TOKEN: 'internal' } });
    // The existing room facade references this collector; a failing collector simulates metrics I/O.
    const push = vi.spyOn(harness.room.metricsRequests, 'push').mockImplementationOnce(() => { throw new Error('metrics offline'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const peer = await harness.connect('alice');
      await harness.advance(0);
      expect(peer.closes).toEqual([]); expect(peer.messages().some(m => m.type === 'snapshot')).toBe(true);
      expect(harness.room.storage.alarmAt).toBe(Date.now() + 60_000);
      await harness.advance(60_000); expect(harness.room.metricsRequests).toHaveLength(1);
    } finally { push.mockRestore(); warn.mockRestore(); }
  });

  it('does not block onConnect while the metrics shard fetch is still pending (F340)', async () => {
    harness = new PresenceServerHarness({ env: { PARTYKIT_INTERNAL_TOKEN: 'internal' } });
    let resolveMetricsFetch!: () => void;
    const pendingFetch = new Promise<Response>((resolve) => {
      resolveMetricsFetch = () => resolve(new Response(null, { status: 204 }));
    });
    const metricsFetch = vi.fn(() => pendingFetch);
    const party = (harness.server as unknown as {
      room: { context: { parties: { main: { get: (id: string) => { fetch: typeof metricsFetch } } } } };
    }).room.context.parties.main;
    const getSpy = vi.spyOn(party, 'get').mockReturnValueOnce({ fetch: metricsFetch });
    try {
      const peer = await harness.connect('alice');
      expect(peer.messages().some(m => m.type === 'snapshot')).toBe(true);
      await harness.advance(0);
      expect(metricsFetch).toHaveBeenCalledTimes(1);
      resolveMetricsFetch();
      await harness.advance(0);
    } finally {
      getSpy.mockRestore();
    }
  });

  it('refreshes online counts after hibernation and clears the final connection without a recurring timer', async () => {
    harness = new PresenceServerHarness({ env: { PARTYKIT_INTERNAL_TOKEN: 'internal' } });
    const peer = await harness.connect('alice');
    sendPresence(harness, peer, presencePayload({ mode: 'play' }));
    await harness.advance(3_100); expect(vi.getTimerCount()).toBe(0);
    await harness.reactivate(); await harness.advance(180_000);
    const last = JSON.parse(String(harness.room.metricsRequests.at(-1)?.init?.body));
    expect(last).toMatchObject({ totalConnections: 1, playConnections: 1 });
    expect(Date.now() - Date.parse(last.updatedAt)).toBeLessThan(60_000);
    expect(vi.getTimerCount()).toBe(0);
    harness.close(peer); await harness.advance(3_100);
    expect(harness.room.storage.alarmAt).toBeNull(); expect(vi.getTimerCount()).toBe(0);
    expect(JSON.parse(String(harness.room.metricsRequests.at(-1)?.init?.body))).toMatchObject({ totalConnections: 0 });
  });

  it('removes the metrics row when a shard reports its final disconnect', async () => {
    harness = new PresenceServerHarness({ roomId: METRICS_ROOM_ID, env: { PARTYKIT_INTERNAL_TOKEN: 'internal' } });
    const post = (totalConnections: number) => harness!.server.onRequest(new Request(`https://presence.example.test/parties/main/${METRICS_ROOM_ID}/heartbeat`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-partykit-internal-token': 'internal' },
      body: JSON.stringify({ shardId: '0,0', totalConnections, playConnections: 0, editConnections: 0, updatedAt: new Date().toISOString() }),
    }) as never);
    await post(1); expect(harness.room.storage.peek('shard:0,0')).toBeDefined();
    await post(0); expect(harness.room.storage.peek('shard:0,0')).toBeUndefined();
  });

  it('sends at most one forced heartbeat per shard every 3 s, then reports the latest state', async () => {
    harness = new PresenceServerHarness({ env: { PARTYKIT_INTERNAL_TOKEN: 'internal' } });
    const alice = await harness.connect('alice');
    await harness.advance(0);
    expect(harness.room.metricsRequests).toHaveLength(1); // the join

    for (let room = 1; room <= 5; room += 1) {
      sendPresence(harness, alice, presencePayload({ roomX: room, roomY: 0 }));
      await harness.advance(100);
    }
    expect(harness.room.metricsRequests).toHaveLength(1);

    await harness.advance(3_000);
    expect(harness.room.metricsRequests).toHaveLength(2);
    const last = JSON.parse(String(harness.room.metricsRequests[1].init?.body)) as Record<string, unknown>;
    expect(last).toMatchObject({ shardId: harness.room.id });

    await harness.advance(10_000);
    expect(harness.room.metricsRequests).toHaveLength(2); // nothing changed since
  });

  it('prunes stale heartbeats at most once a minute instead of listing storage on every heartbeat', async () => {
    harness = new PresenceServerHarness({ roomId: METRICS_ROOM_ID, env: { PARTYKIT_INTERNAL_TOKEN: 'internal' } });
    const list = vi.spyOn(harness.room.storage, 'list');
    const post = (shardId: string) => harness!.server.onRequest(new Request(`https://presence.example.test/parties/main/${METRICS_ROOM_ID}/heartbeat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-partykit-internal-token': 'internal' },
      body: JSON.stringify({ shardId, updatedAt: new Date().toISOString(), totalConnections: 1, playConnections: 0, editConnections: 0 }),
    }) as never);
    for (let i = 0; i < 5; i += 1) expect((await post(`world-shard-${i}`)).status).toBe(200);
    expect(list).toHaveBeenCalledTimes(1);
    await harness.advance(60_000);
    await post('world-shard-0');
    expect(list).toHaveBeenCalledTimes(2);
  });
});
