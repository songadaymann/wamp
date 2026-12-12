import { describe, expect, it, vi } from 'vitest';
import {
  getPlacedNoteInstrument,
  getPlacedNoteScaleDegree,
  getPlacedRhythmBeatDivision,
  normalizeNoteInstrument,
  normalizeNoteScaleDegree,
  normalizeRhythmBeatDivision,
} from '../../config';
import {
  applyRoomDraftCommands,
  normalizeRoomDraftCommandsRequestBody,
} from '../../cloudflare/worker/rooms/commandCore';
import { createDefaultRoomSnapshot, cloneRoomSnapshot } from '../../persistence/roomModel';
import { buildRoomVersionFingerprint } from '../../persistence/roomVersionLineage';
import { playMusicalNoteSfx } from '../../audio/proceduralSfx';
import { evaluateRhythmSwitchBlock, OverworldMusicReactiveController } from './musicReactiveController';
import type { RoomMusicController } from '../../music/controller';
import type { LoadedRoomObject } from './liveObjects/model';

function createFakeMusicController(active: boolean, beatIndex = 0, beatPhase = 0): RoomMusicController {
  return {
    getPlayheadInfo: () => (active ? {
      kind: 'pattern',
      audioCurrentTime: (beatIndex + beatPhase) * 0.5,
      patternStartTime: 0,
      transportStartTime: null,
      loopDurationSec: 4,
      outputLatencySec: 0,
      stemLoopStartedAt: null,
    } : {
      kind: null,
      audioCurrentTime: null,
      patternStartTime: null,
      transportStartTime: null,
      loopDurationSec: null,
      outputLatencySec: 0,
      stemLoopStartedAt: null,
    }),
    getBeatClockInfo: () => ({
      bpm: active ? 120 : null,
      beatsPerBar: 4,
      keyTonic: 'C',
      keyMode: 'major',
      barStartStep: 0,
    }),
    setUnderwaterMuffle: vi.fn(),
    setIntensityBoost: vi.fn(),
  } as unknown as RoomMusicController;
}

function createFakeSwitchBlock(id: 'switch_block_on' | 'switch_block_off', division: 1 | 2 | 4 | null): LoadedRoomObject {
  const body = { enable: id === 'switch_block_on', updateFromGameObject: vi.fn() };
  let alpha = id === 'switch_block_on' ? 1 : 0.16;
  return {
    key: `fake:${id}`,
    placedInstanceId: `inst-${id}`,
    rhythmBeatDivision: division,
    config: { id, category: 'platform' },
    sprite: {
      active: true,
      visible: true,
      body,
      scaleX: 1,
      scaleY: 1,
      setScale: vi.fn(),
      setAlpha: vi.fn((next: number) => { alpha = next; }),
      get alpha() { return alpha; },
    },
    runtime: {},
  } as unknown as LoadedRoomObject;
}

describe('PR 3B beat-synced creator objects', () => {
  it('normalizes rhythm and musical note fields and strips invalid targets', () => {
    expect(normalizeRhythmBeatDivision(1)).toBe(1);
    expect(normalizeRhythmBeatDivision(2)).toBe(2);
    expect(normalizeRhythmBeatDivision(4)).toBe(4);
    expect(normalizeRhythmBeatDivision(3)).toBeNull();
    expect(normalizeNoteScaleDegree(0)).toBe(0);
    expect(normalizeNoteScaleDegree(14)).toBe(14);
    expect(normalizeNoteScaleDegree(15)).toBeNull();
    expect(normalizeNoteInstrument('saw')).toBe('saw');
    expect(normalizeNoteInstrument('piano')).toBeNull();

    expect(getPlacedRhythmBeatDivision({ id: 'switch_block_on', rhythmBeatDivision: 2 })).toBe(2);
    expect(getPlacedRhythmBeatDivision({ id: 'bounce_pad', rhythmBeatDivision: 2 })).toBeNull();
    expect(getPlacedNoteScaleDegree({ id: 'bounce_pad', noteScaleDegree: 7 })).toBe(7);
    expect(getPlacedNoteScaleDegree({ id: 'switch_block_on', noteScaleDegree: 7 })).toBeNull();
    expect(getPlacedNoteInstrument({ id: 'bounce_pad', noteScaleDegree: 4, noteInstrument: null })).toBe('triangle');
    expect(getPlacedNoteInstrument({ id: 'bounce_pad', noteScaleDegree: null, noteInstrument: 'square' })).toBeNull();

    const base = createDefaultRoomSnapshot('0,0', { x: 0, y: 0 });
    const normalized = cloneRoomSnapshot({
      ...base,
      placedObjects: [
        { id: 'switch_block_on', x: 32, y: 32, instanceId: 'sb1', rhythmBeatDivision: 2, noteScaleDegree: 4, noteInstrument: 'square' },
        { id: 'bounce_pad', x: 64, y: 32, instanceId: 'bp1', rhythmBeatDivision: 4, noteScaleDegree: 7, noteInstrument: 'saw' },
      ],
    });
    expect(normalized.placedObjects[0]).toMatchObject({ rhythmBeatDivision: 2, noteScaleDegree: null, noteInstrument: null });
    expect(normalized.placedObjects[1]).toMatchObject({ rhythmBeatDivision: null, noteScaleDegree: 7, noteInstrument: 'saw' });
  });

  it('changes roomVersionLineage fingerprint when beat-synced fields change', () => {
    const base = createDefaultRoomSnapshot('0,0', { x: 0, y: 0 });
    const plain = cloneRoomSnapshot({
      ...base,
      placedObjects: [
        { id: 'switch_block_on', x: 32, y: 32, instanceId: 'sb1' },
        { id: 'bounce_pad', x: 64, y: 32, instanceId: 'bp1' },
      ],
    });
    const rhythm = cloneRoomSnapshot({
      ...plain,
      placedObjects: [
        { ...plain.placedObjects[0], rhythmBeatDivision: 2 },
        plain.placedObjects[1],
      ],
    });
    const note = cloneRoomSnapshot({
      ...plain,
      placedObjects: [
        plain.placedObjects[0],
        { ...plain.placedObjects[1], noteScaleDegree: 4, noteInstrument: 'square' },
      ],
    });
    expect(buildRoomVersionFingerprint(rhythm)).not.toBe(buildRoomVersionFingerprint(plain));
    expect(buildRoomVersionFingerprint(note)).not.toBe(buildRoomVersionFingerprint(plain));
  });

  it('validates and applies beat-synced object configuration in Worker commandCore', () => {
    const base = createDefaultRoomSnapshot('0,0', { x: 0, y: 0 });
    const parsed = normalizeRoomDraftCommandsRequestBody({
      base: 'current_draft',
      commands: [
        { type: 'place_object', ref: 'sb', objectId: 'switch_block_off', tileX: 2, tileY: 4 },
        { type: 'configure_object', target: { ref: 'sb' }, rhythmBeatDivision: 2 },
        { type: 'place_object', ref: 'bp', objectId: 'bounce_pad', tileX: 4, tileY: 4 },
        { type: 'configure_object', target: { ref: 'bp' }, noteScaleDegree: 5, noteInstrument: 'square' },
      ],
    });
    const result = applyRoomDraftCommands(base, parsed.commands);
    const sb = result.snapshot.placedObjects.find((o) => o.id === 'switch_block_off');
    const bp = result.snapshot.placedObjects.find((o) => o.id === 'bounce_pad');
    expect(sb?.rhythmBeatDivision).toBe(2);
    expect(bp?.noteScaleDegree).toBe(5);
    expect(bp?.noteInstrument).toBe('square');

    expect(() => {
      const bad = normalizeRoomDraftCommandsRequestBody({
        base: 'current_draft',
        commands: [
          { type: 'place_object', ref: 'bp', objectId: 'bounce_pad', tileX: 4, tileY: 4 },
          { type: 'configure_object', target: { ref: 'bp' }, rhythmBeatDivision: 2 },
        ],
      });
      applyRoomDraftCommands(base, bad.commands);
    }).toThrow(/rhythmBeatDivision only applies/);
  });

  it('evaluates rhythm toggle parity, pre-flip telegraph, active/suspended clock fallback, and clean reset', () => {
    expect(evaluateRhythmSwitchBlock('switch_block_on', 2, 0, 0.2)).toEqual({ enabled: true, telegraph: 0 });
    expect(evaluateRhythmSwitchBlock('switch_block_on', 2, 1, 0.75).telegraph).toBeCloseTo(0.5, 4);
    expect(evaluateRhythmSwitchBlock('switch_block_on', 2, 2, 0.1).enabled).toBe(false);
    expect(evaluateRhythmSwitchBlock('switch_block_off', 2, 2, 0.1).enabled).toBe(true);

    // Silent room (music inactive): 120 BPM fallback driven by gameplayNowMs (500ms per beat).
    const onBlock = createFakeSwitchBlock('switch_block_on', 1);
    const offBlock = createFakeSwitchBlock('switch_block_off', 1);
    const controller = new OverworldMusicReactiveController(createFakeMusicController(false));

    controller.syncFrame({ inPlayMode: true, inWater: false, isUrgentTimer: false, gameplayNowMs: 100, currentRoomObjects: [onBlock, offBlock] });
    expect((onBlock.sprite.body as unknown as { enable: boolean }).enable).toBe(true);
    expect((offBlock.sprite.body as unknown as { enable: boolean }).enable).toBe(false);

    controller.syncFrame({ inPlayMode: true, inWater: false, isUrgentTimer: false, gameplayNowMs: 600, currentRoomObjects: [onBlock, offBlock] });
    expect((onBlock.sprite.body as unknown as { enable: boolean }).enable).toBe(false);
    expect((offBlock.sprite.body as unknown as { enable: boolean }).enable).toBe(true);

    // Paused (gameplayNowMs stays at 600ms): deterministic, stays flipped
    controller.syncFrame({ inPlayMode: true, inWater: false, isUrgentTimer: false, gameplayNowMs: 600, currentRoomObjects: [onBlock, offBlock] });
    expect((onBlock.sprite.body as unknown as { enable: boolean }).enable).toBe(false);
    expect((offBlock.sprite.body as unknown as { enable: boolean }).enable).toBe(true);

    // Exit play mode: restores initial states
    controller.syncFrame({ inPlayMode: false, inWater: false, isUrgentTimer: false, gameplayNowMs: 600, currentRoomObjects: [onBlock, offBlock] });
    expect((onBlock.sprite.body as unknown as { enable: boolean }).enable).toBe(true);
    expect((offBlock.sprite.body as unknown as { enable: boolean }).enable).toBe(false);

    // Active music clock running: follows music beat 1 even when gameplayNowMs is 0
    const activeController = new OverworldMusicReactiveController(createFakeMusicController(true, 1, 0.2), () => true);
    activeController.syncFrame({ inPlayMode: true, inWater: false, isUrgentTimer: false, gameplayNowMs: 0, currentRoomObjects: [onBlock, offBlock] });
    expect((onBlock.sprite.body as unknown as { enable: boolean }).enable).toBe(false);
    expect((offBlock.sprite.body as unknown as { enable: boolean }).enable).toBe(true);

    // Suspended AudioContext with active room music: falls back to gameplayNowMs instead of freezing on beat 0!
    const suspendedController = new OverworldMusicReactiveController(createFakeMusicController(true, 0, 0), () => false);
    suspendedController.syncFrame({ inPlayMode: true, inWater: false, isUrgentTimer: false, gameplayNowMs: 600, currentRoomObjects: [onBlock, offBlock] });
    expect((onBlock.sprite.body as unknown as { enable: boolean }).enable).toBe(false);
    expect((offBlock.sprite.body as unknown as { enable: boolean }).enable).toBe(true);

    // NaN volumeMultiplier never throws in playMusicalNoteSfx
    expect(playMusicalNoteSfx(440, 'triangle', Number.NaN)).toBe(false);
  });
});
