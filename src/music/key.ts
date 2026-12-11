export const ROOM_MUSIC_KEY_TONICS = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const;

export type RoomMusicKeyTonic = typeof ROOM_MUSIC_KEY_TONICS[number];

export const ROOM_MUSIC_KEY_MODES = ['major', 'minor'] as const;
export type RoomMusicKeyMode = typeof ROOM_MUSIC_KEY_MODES[number];

export const DEFAULT_ROOM_MUSIC_KEY_TONIC: RoomMusicKeyTonic = 'C';
export const DEFAULT_ROOM_MUSIC_KEY_MODE: RoomMusicKeyMode = 'major';

const TONIC_TO_SEMITONE = new Map<RoomMusicKeyTonic, number>(
  ROOM_MUSIC_KEY_TONICS.map((tonic, index) => [tonic, index]),
);

const LETTER_BASE_SEMITONE: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const MAJOR_SCALE_INTERVALS = [0, 2, 4, 5, 7, 9, 11] as const;
const NATURAL_MINOR_SCALE_INTERVALS = [0, 2, 3, 5, 7, 8, 10] as const;
const PITCH_CLASS_PATTERN = /^([A-Ga-g])([#b]{0,2})(?:-?\d+)?$/;

function normalizeEnharmonicPitchClass(value: string): RoomMusicKeyTonic | null {
  const match = PITCH_CLASS_PATTERN.exec(value.trim());
  if (!match) {
    return null;
  }

  const base = LETTER_BASE_SEMITONE[match[1].toUpperCase()];
  if (base === undefined) {
    return null;
  }

  let accidentalOffset = 0;
  for (const ch of match[2]) {
    accidentalOffset += ch === '#' ? 1 : -1;
  }

  const semitone = (((base + accidentalOffset) % 12) + 12) % 12;
  return ROOM_MUSIC_KEY_TONICS[semitone] ?? null;
}

export function normalizeRoomMusicKeyTonic(value: unknown): RoomMusicKeyTonic {
  if (typeof value !== 'string') {
    return DEFAULT_ROOM_MUSIC_KEY_TONIC;
  }

  return normalizeEnharmonicPitchClass(value) ?? DEFAULT_ROOM_MUSIC_KEY_TONIC;
}

export function normalizeRoomMusicKeyMode(value: unknown): RoomMusicKeyMode {
  return value === 'minor' ? 'minor' : DEFAULT_ROOM_MUSIC_KEY_MODE;
}

export function getRoomMusicKeySemitone(tonic: RoomMusicKeyTonic): number {
  return TONIC_TO_SEMITONE.get(tonic) ?? 0;
}

export function getRoomMusicKeyDeltaSemitones(
  sourceTonic: RoomMusicKeyTonic,
  targetTonic: RoomMusicKeyTonic,
): number {
  return getRoomMusicKeySemitone(targetTonic) - getRoomMusicKeySemitone(sourceTonic);
}

export function getRelativeRoomMusicKey(
  tonic: RoomMusicKeyTonic,
  mode: RoomMusicKeyMode,
  targetMode: RoomMusicKeyMode,
): { tonic: RoomMusicKeyTonic; mode: RoomMusicKeyMode } {
  if (mode === targetMode) {
    return { tonic, mode };
  }

  const semitone = getRoomMusicKeySemitone(tonic);
  if (mode === 'major') {
    return {
      tonic: ROOM_MUSIC_KEY_TONICS[(semitone + 9) % 12] ?? tonic,
      mode: 'minor',
    };
  }

  return {
    tonic: ROOM_MUSIC_KEY_TONICS[(semitone + 3) % 12] ?? tonic,
    mode: 'major',
  };
}

function getCandidateScaleSemitones(
  tonic: RoomMusicKeyTonic,
  mode: RoomMusicKeyMode,
): Set<number> {
  const tonicSemitone = getRoomMusicKeySemitone(tonic);
  const intervals = mode === 'major' ? MAJOR_SCALE_INTERVALS : NATURAL_MINOR_SCALE_INTERVALS;
  return new Set(intervals.map((interval) => (tonicSemitone + interval) % 12));
}

export function detectRoomMusicKeyFromMidiSequence(
  values: readonly number[],
): { tonic: RoomMusicKeyTonic; mode: RoomMusicKeyMode } | null {
  const midis = values
    .filter((value) => Number.isFinite(value))
    .map((value) => Math.round(value));
  if (midis.length === 0) {
    return null;
  }

  const semitones = midis.map((midi) => ((midi % 12) + 12) % 12);
  const firstSemitone = semitones[0] ?? null;
  const lastSemitone = semitones.at(-1) ?? null;
  const lowestSemitone = ((Math.min(...midis) % 12) + 12) % 12;
  const pitchClassCounts = new Map<number, number>();
  for (const semitone of semitones) {
    pitchClassCounts.set(semitone, (pitchClassCounts.get(semitone) ?? 0) + 1);
  }
  const mostFrequentCount = Math.max(...pitchClassCounts.values());

  let bestMatch:
    | {
        tonic: RoomMusicKeyTonic;
        mode: RoomMusicKeyMode;
        score: number;
        tiebreak: number;
      }
    | null = null;

  for (const tonic of ROOM_MUSIC_KEY_TONICS) {
    const tonicSemitone = getRoomMusicKeySemitone(tonic);
    for (const mode of ROOM_MUSIC_KEY_MODES) {
      const candidateScale = getCandidateScaleSemitones(tonic, mode);
      let score = 0;
      for (const semitone of semitones) {
        score += candidateScale.has(semitone) ? 3 : -4;
        if (semitone === tonicSemitone) {
          score += 2;
        }
      }

      const tonicCount = pitchClassCounts.get(tonicSemitone) ?? 0;
      const tiebreak =
        (lastSemitone === tonicSemitone ? 12 : 0) +
        (firstSemitone === tonicSemitone ? 6 : 0) +
        (lowestSemitone === tonicSemitone ? 4 : 0) +
        tonicCount * 2 +
        (tonicCount === mostFrequentCount ? 3 : 0);

      if (
        !bestMatch ||
        score > bestMatch.score ||
        (score === bestMatch.score && tiebreak > bestMatch.tiebreak)
      ) {
        bestMatch = {
          tonic,
          mode,
          score,
          tiebreak,
        };
      }
    }
  }

  return bestMatch
    ? {
        tonic: bestMatch.tonic,
        mode: bestMatch.mode,
      }
    : null;
}
