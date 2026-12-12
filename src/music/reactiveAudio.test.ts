import { describe, expect, it } from 'vitest';
import {
  ComboPitchTracker,
  getHarmonicComboPlaybackRate,
  getScaleDegreeSemitoneOffset,
  getScaleNoteFrequencyHz,
} from './reactiveAudio';

describe('music reactive audio helpers', () => {
  it('computes diatonic and pentatonic scale degree offsets for major and minor modes', () => {
    expect(getScaleDegreeSemitoneOffset(0, 'major', false)).toBe(0);
    expect(getScaleDegreeSemitoneOffset(2, 'major', false)).toBe(4);
    expect(getScaleDegreeSemitoneOffset(2, 'minor', false)).toBe(3);
    expect(getScaleDegreeSemitoneOffset(7, 'major', false)).toBe(12);
    expect(getScaleDegreeSemitoneOffset(5, 'minor', true)).toBe(12);
  });

  it('escalates combo playbackRate monotonically within safe bounds and resets after timeout', () => {
    const tracker = new ComboPitchTracker(1_600, 5);
    const first = tracker.advance(1_000, 'C', 'major');
    const second = tracker.advance(1_400, 'C', 'major');
    const third = tracker.advance(1_900, 'C', 'major');
    expect(first.step).toBe(0);
    expect(second.step).toBe(1);
    expect(third.step).toBe(2);
    expect(second.playbackRateMultiplier).toBeGreaterThan(first.playbackRateMultiplier);
    expect(third.playbackRateMultiplier).toBeGreaterThan(second.playbackRateMultiplier);

    const reset = tracker.advance(4_000, 'C', 'major');
    expect(reset.step).toBe(0);
    expect(reset.playbackRateMultiplier).toBeCloseTo(getHarmonicComboPlaybackRate(0, 'C', 'major'));
  });

  it('computes exact musical note frequencies locked to key tonic and mode', () => {
    // A4 = 440 Hz (degree 5 in C major: C4 + 9 semitones = A4).
    expect(getScaleNoteFrequencyHz(5, 'C', 'major', 4)).toBeCloseTo(440, 2);
    // C5 = 523.25 Hz (degree 7 in C major).
    expect(getScaleNoteFrequencyHz(7, 'C', 'major', 4)).toBeCloseTo(523.25, 1);
    // D4 = 293.66 Hz (degree 0 in D minor).
    expect(getScaleNoteFrequencyHz(0, 'D', 'minor', 4)).toBeCloseTo(293.66, 1);
  });
});
