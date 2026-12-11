import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROOM_MUSIC_KEY_MODE,
  DEFAULT_ROOM_MUSIC_KEY_TONIC,
  ROOM_MUSIC_KEY_TONICS,
  detectRoomMusicKeyFromMidiSequence,
  getRelativeRoomMusicKey,
  getRoomMusicKeyDeltaSemitones,
  getRoomMusicKeySemitone,
  normalizeRoomMusicKeyMode,
  normalizeRoomMusicKeyTonic,
} from './key';

describe('room music key utilities (F315)', () => {
  it('normalizes all 12 sharp tonics, flats, edge enharmonics, lowercase, and octaves', () => {
    for (const tonic of ROOM_MUSIC_KEY_TONICS) {
      expect(normalizeRoomMusicKeyTonic(tonic)).toBe(tonic);
    }
    expect(normalizeRoomMusicKeyTonic('Db')).toBe('C#');
    expect(normalizeRoomMusicKeyTonic('Eb')).toBe('D#');
    expect(normalizeRoomMusicKeyTonic('Gb')).toBe('F#');
    expect(normalizeRoomMusicKeyTonic('Ab')).toBe('G#');
    expect(normalizeRoomMusicKeyTonic('Bb')).toBe('A#');
    expect(normalizeRoomMusicKeyTonic('Cb')).toBe('B');
    expect(normalizeRoomMusicKeyTonic('Fb')).toBe('E');
    expect(normalizeRoomMusicKeyTonic('E#')).toBe('F');
    expect(normalizeRoomMusicKeyTonic('B#')).toBe('C');
    expect(normalizeRoomMusicKeyTonic('bb')).toBe('A#');
    expect(normalizeRoomMusicKeyTonic('f#4')).toBe('F#');
    expect(normalizeRoomMusicKeyTonic('C4')).toBe('C');
    expect(normalizeRoomMusicKeyTonic('  Db-1  ')).toBe('C#');
    expect(normalizeRoomMusicKeyTonic('invalid')).toBe(DEFAULT_ROOM_MUSIC_KEY_TONIC);
    expect(normalizeRoomMusicKeyTonic(null)).toBe(DEFAULT_ROOM_MUSIC_KEY_TONIC);
  });

  it('normalizes key modes and semitone deltas', () => {
    expect(normalizeRoomMusicKeyMode('minor')).toBe('minor');
    expect(normalizeRoomMusicKeyMode('major')).toBe('major');
    expect(normalizeRoomMusicKeyMode('dorian')).toBe(DEFAULT_ROOM_MUSIC_KEY_MODE);
    expect(getRoomMusicKeySemitone('C')).toBe(0);
    expect(getRoomMusicKeySemitone('B')).toBe(11);
    expect(getRoomMusicKeyDeltaSemitones('C', 'G')).toBe(7);
    expect(getRoomMusicKeyDeltaSemitones('G', 'C')).toBe(-7);
  });

  it('computes relative major and minor keys across all 12 tonics', () => {
    expect(getRelativeRoomMusicKey('C', 'major', 'minor')).toEqual({ tonic: 'A', mode: 'minor' });
    expect(getRelativeRoomMusicKey('A', 'minor', 'major')).toEqual({ tonic: 'C', mode: 'major' });
    expect(getRelativeRoomMusicKey('F#', 'major', 'minor')).toEqual({ tonic: 'D#', mode: 'minor' });
    expect(getRelativeRoomMusicKey('D#', 'minor', 'major')).toEqual({ tonic: 'F#', mode: 'major' });
    expect(getRelativeRoomMusicKey('G', 'major', 'major')).toEqual({ tonic: 'G', mode: 'major' });

    for (const tonic of ROOM_MUSIC_KEY_TONICS) {
      const relMinor = getRelativeRoomMusicKey(tonic, 'major', 'minor');
      expect(getRelativeRoomMusicKey(relMinor.tonic, 'minor', 'major')).toEqual({ tonic, mode: 'major' });
    }
  });

  it('detects major and natural minor keys from MIDI note sequences', () => {
    expect(detectRoomMusicKeyFromMidiSequence([])).toBeNull();
    // C major scale ending on C
    expect(detectRoomMusicKeyFromMidiSequence([60, 62, 64, 65, 67, 69, 71, 60])).toEqual({
      tonic: 'C',
      mode: 'major',
    });
    // A natural minor phrase starting and ending on A
    expect(detectRoomMusicKeyFromMidiSequence([57, 60, 64, 62, 60, 59, 57])).toEqual({
      tonic: 'A',
      mode: 'minor',
    });
    // F# major arpeggio
    expect(detectRoomMusicKeyFromMidiSequence([66, 70, 73, 78, 73, 70, 66])).toEqual({
      tonic: 'F#',
      mode: 'major',
    });
  });
});
