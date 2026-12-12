import { describe, expect, it } from 'vitest';
import {
  createMusicBeatState,
  sampleFallbackGameplayBeatState,
  sampleMusicBeatState,
} from './beatClock';
import type { RoomMusicPlayheadInfo } from './controller';

function makePlayhead(overrides: Partial<RoomMusicPlayheadInfo> = {}): RoomMusicPlayheadInfo {
  return {
    audioCurrentTime: 10,
    transportStartTime: 8,
    patternStartTime: 8,
    loopDurationSec: 8,
    kind: 'pattern',
    swingPercent: 0,
    segmentCount: null,
    outputLatencySec: 0,
    ...overrides,
  };
}

describe('music beat clock', () => {
  it('returns inactive state when no music is playing', () => {
    const out = createMusicBeatState();
    sampleMusicBeatState(
      makePlayhead({ kind: null, audioCurrentTime: null }),
      { bpm: 120, beatsPerBar: 4, keyTonic: 'D', keyMode: 'minor' },
      out,
    );
    expect(out.active).toBe(false);
    expect(out.beatPulse).toBe(0);
    expect(out.keyTonic).toBe('D');
    expect(out.keyMode).toBe('minor');
  });

  it('computes beat index, phase, and cubic decay pulse with latency compensation', () => {
    const out = createMusicBeatState();
    // 120 BPM = 2 beats/sec. Elapsed = (10.25 - 0.05) - 8 = 2.20s = 4.40 beats.
    sampleMusicBeatState(
      makePlayhead({ audioCurrentTime: 10.25, outputLatencySec: 0.05 }),
      { bpm: 120, beatsPerBar: 4, keyTonic: 'G', keyMode: 'major' },
      out,
    );
    expect(out.active).toBe(true);
    expect(out.beatIndex).toBe(4);
    expect(out.beatPhase).toBeCloseTo(0.4, 5);
    expect(out.beatPulse).toBeCloseTo(0.6 ** 3, 5);
  });

  it('derives steady fallback beats from gameplayNow(scene) when music is muted/silent', () => {
    const out = createMusicBeatState();
    sampleFallbackGameplayBeatState(1_250, 120, out); // 1.25s * 2 beats/sec = 2.5 beats
    expect(out.active).toBe(true);
    expect(out.beatIndex).toBe(2);
    expect(out.beatPhase).toBeCloseTo(0.5, 5);
    expect(out.beatPulse).toBeCloseTo(0.125, 5);
  });
});
