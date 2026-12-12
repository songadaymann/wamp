import { describe, expect, it, vi } from 'vitest';
import type { AudioEngine } from '../audio/engine';
import { RoomMusicController } from './controller';

interface MockAudioParam {
  value: number;
  setValueAtTime: ReturnType<typeof vi.fn>;
  setTargetAtTime: ReturnType<typeof vi.fn>;
}

interface MockFilter {
  type: string;
  frequency: MockAudioParam;
  Q: MockAudioParam;
  gain: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
}

function createFilterHarness() {
  const filters: MockFilter[] = [];
  const musicBus = {
    gain: {
      value: 1,
      setValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn(),
    },
    connect: vi.fn(),
  };
  const context = {
    currentTime: 5,
    sampleRate: 44100,
    createGain: vi.fn(() => ({
      gain: { value: 1, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createBiquadFilter: vi.fn(() => {
      const f = {
        type: 'lowpass',
        frequency: { value: 0, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
        Q: { value: 0, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
        gain: { value: 0, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
        connect: vi.fn(),
      };
      filters.push(f as never);
      return f;
    }),
    createBuffer: vi.fn(() => ({ duration: 1, getChannelData: () => new Float32Array(128) })),
    createBufferSource: vi.fn(() => ({
      buffer: null,
      loop: false,
      loopStart: 0,
      loopEnd: 0,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      disconnect: vi.fn(),
      addEventListener: vi.fn(),
    })),
    createOscillator: vi.fn(() => ({
      type: 'triangle',
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      disconnect: vi.fn(),
      addEventListener: vi.fn(),
    })),
  };
  const engine = {
    init: vi.fn(),
    peekContext: vi.fn(() => context),
    getContext: vi.fn(() => context),
    getMusicBus: vi.fn(() => musicBus),
    resume: vi.fn(() => Promise.resolve(true)),
    getDebugState: vi.fn(() => ({})),
  } as unknown as AudioEngine;

  return { controller: new RoomMusicController(engine), context, musicBus, filters };
}

describe('RoomMusicController reactive audio features', () => {
  it('combines named ducking channels using minimum active multiplier without clobbering video duck', () => {
    const { controller, musicBus } = createFilterHarness();
    // Trigger masterGain initialization via previewPatternCell / ensureMasterGain indirectly
    (controller as unknown as { ensureMasterGain: (ctx: unknown) => unknown }).ensureMasterGain(
      (controller as unknown as { engine: { getContext: () => unknown } }).engine.getContext(),
    );

    controller.setDuckChannel('video', 0);
    expect(musicBus.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, 5, 0.05);

    controller.setDuckChannel('sting', 0.36);
    // Still 0 because video channel is lower; no gain change emitted.
    expect(musicBus.gain.setTargetAtTime).toHaveBeenCalledTimes(1);

    controller.setDuckChannel('video', 1);
    // Releasing video restores only to sting's 0.36, NOT 1!
    const lastCall = musicBus.gain.setTargetAtTime.mock.calls.at(-1);
    expect(lastCall?.[0]).toBeCloseTo(0.82 * 0.6 * 0.36, 4);

    controller.setDuckChannel('sting', 1);
    expect(musicBus.gain.setTargetAtTime.mock.calls.at(-1)?.[0]).toBeCloseTo(0.82 * 0.6, 4);
  });

  it('wires lowpass underwater filter and highshelf presence boost when createBiquadFilter exists', () => {
    const { controller, filters } = createFilterHarness();
    (controller as unknown as { ensureMasterGain: (ctx: unknown) => unknown }).ensureMasterGain(
      (controller as unknown as { engine: { getContext: () => unknown } }).engine.getContext(),
    );

    expect(filters).toHaveLength(2);
    const [lowpass, presence] = filters;
    expect(lowpass.type).toBe('lowpass');
    expect(presence.type).toBe('highshelf');

    controller.setUnderwaterMuffle(true);
    expect(lowpass.frequency.setTargetAtTime).toHaveBeenLastCalledWith(750, 5, 0.08);
    controller.setUnderwaterMuffle(false);
    expect(lowpass.frequency.setTargetAtTime).toHaveBeenLastCalledWith(22_000, 5, 0.08);

    controller.setIntensityBoost(true);
    expect(presence.gain.setTargetAtTime).toHaveBeenLastCalledWith(2.5, 5, 0.12);
    controller.setIntensityBoost(false);
    expect(presence.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, 5, 0.12);
  });

  it('returns null beat clock metadata when idle', () => {
    const { controller } = createFilterHarness();
    expect(controller.getBeatClockInfo()).toEqual({
      bpm: null,
      beatsPerBar: null,
      keyTonic: null,
      keyMode: null,
    });
  });
});
