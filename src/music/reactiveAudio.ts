import {
  DEFAULT_ROOM_MUSIC_KEY_MODE,
  DEFAULT_ROOM_MUSIC_KEY_TONIC,
  getRoomMusicKeySemitone,
  type RoomMusicKeyMode,
  type RoomMusicKeyTonic,
} from './key';

const MAJOR_SCALE_SEMITONES = [0, 2, 4, 5, 7, 9, 11] as const;
const MINOR_SCALE_SEMITONES = [0, 2, 3, 5, 7, 8, 10] as const;
const MAJOR_PENTATONIC_SEMITONES = [0, 2, 4, 7, 9] as const;
const MINOR_PENTATONIC_SEMITONES = [0, 3, 5, 7, 10] as const;

export function getScaleDegreeSemitoneOffset(
  degree: number,
  mode: RoomMusicKeyMode = DEFAULT_ROOM_MUSIC_KEY_MODE,
  pentatonic = false,
): number {
  const scale = pentatonic
    ? (mode === 'minor' ? MINOR_PENTATONIC_SEMITONES : MAJOR_PENTATONIC_SEMITONES)
    : (mode === 'minor' ? MINOR_SCALE_SEMITONES : MAJOR_SCALE_SEMITONES);
  const safeDegree = Math.max(0, Math.floor(Number.isFinite(degree) ? degree : 0));
  const octave = Math.floor(safeDegree / scale.length);
  const index = safeDegree % scale.length;
  return octave * 12 + (scale[index] ?? 0);
}

/**
 * Returns a playbackRateMultiplier locked to the room's key & mode, rising harmonically
 * with combo step while staying within a pleasant [0.75, 2.0] range.
 */
export function getHarmonicComboPlaybackRate(
  step: number,
  tonic: RoomMusicKeyTonic = DEFAULT_ROOM_MUSIC_KEY_TONIC,
  mode: RoomMusicKeyMode = DEFAULT_ROOM_MUSIC_KEY_MODE,
  maxSteps = 7,
): number {
  const clampedStep = Math.max(0, Math.min(maxSteps, Math.floor(step)));
  // Center tonic transposition around [-5..+6] semitones so keys near B don't jump too high.
  const tonicSemitone = getRoomMusicKeySemitone(tonic);
  const centeredTonicOffset = tonicSemitone > 6 ? tonicSemitone - 12 : tonicSemitone;
  const degreeOffset = getScaleDegreeSemitoneOffset(clampedStep, mode, true);
  const totalSemitones = centeredTonicOffset * 0.5 + degreeOffset;
  return Math.min(2.0, Math.max(0.75, Math.pow(2, totalSemitones / 12)));
}

/**
 * Returns exact frequency in Hz for a Musical Note Block scale degree (0..14) in the room's key.
 */
export function getScaleNoteFrequencyHz(
  scaleDegree: number,
  tonic: RoomMusicKeyTonic = DEFAULT_ROOM_MUSIC_KEY_TONIC,
  mode: RoomMusicKeyMode = DEFAULT_ROOM_MUSIC_KEY_MODE,
  baseOctave = 4,
): number {
  const tonicSemitone = getRoomMusicKeySemitone(tonic);
  const degreeOffset = getScaleDegreeSemitoneOffset(scaleDegree, mode, false);
  const midi = (baseOctave + 1) * 12 + tonicSemitone + degreeOffset;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class ComboPitchTracker {
  private step = 0;
  private lastEventAt = -Infinity;

  constructor(
    private readonly windowMs: number,
    private readonly maxStep = 7,
  ) {}

  reset(): void {
    this.step = 0;
    this.lastEventAt = -Infinity;
  }

  advance(
    nowMs: number,
    tonic: RoomMusicKeyTonic = DEFAULT_ROOM_MUSIC_KEY_TONIC,
    mode: RoomMusicKeyMode = DEFAULT_ROOM_MUSIC_KEY_MODE,
  ): { step: number; playbackRateMultiplier: number } {
    if (nowMs - this.lastEventAt <= this.windowMs) {
      this.step = Math.min(this.maxStep, this.step + 1);
    } else {
      this.step = 0;
    }
    this.lastEventAt = nowMs;
    return {
      step: this.step,
      playbackRateMultiplier: getHarmonicComboPlaybackRate(this.step, tonic, mode, this.maxStep),
    };
  }
}
