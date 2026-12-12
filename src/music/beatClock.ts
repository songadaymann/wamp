import {
  DEFAULT_ROOM_MUSIC_KEY_MODE,
  DEFAULT_ROOM_MUSIC_KEY_TONIC,
  type RoomMusicKeyMode,
  type RoomMusicKeyTonic,
} from './key';
import type { RoomMusicPlayheadInfo } from './controller';

export interface RoomMusicBeatClockInfo {
  bpm: number | null;
  beatsPerBar: number | null;
  keyTonic: RoomMusicKeyTonic | null;
  keyMode: RoomMusicKeyMode | null;
}

export interface MusicBeatState {
  active: boolean;
  beatIndex: number;
  beatPhase: number;
  beatPulse: number;
  bpm: number;
  beatsPerBar: number;
  keyTonic: RoomMusicKeyTonic;
  keyMode: RoomMusicKeyMode;
}

const DEFAULT_BPM = 120;
const DEFAULT_BEATS_PER_BAR = 4;

export function createMusicBeatState(): MusicBeatState {
  return {
    active: false,
    beatIndex: 0,
    beatPhase: 0,
    beatPulse: 0,
    bpm: DEFAULT_BPM,
    beatsPerBar: DEFAULT_BEATS_PER_BAR,
    keyTonic: DEFAULT_ROOM_MUSIC_KEY_TONIC,
    keyMode: DEFAULT_ROOM_MUSIC_KEY_MODE,
  };
}

/**
 * Samples the room music transport into a reusable beat-state record (zero per-frame allocations).
 */
export function sampleMusicBeatState(
  playhead: RoomMusicPlayheadInfo,
  info: RoomMusicBeatClockInfo,
  out: MusicBeatState = createMusicBeatState(),
): MusicBeatState {
  const bpm = info.bpm !== null && Number.isFinite(info.bpm) && info.bpm > 0 ? info.bpm : DEFAULT_BPM;
  const beatsPerBar =
    info.beatsPerBar !== null && Number.isFinite(info.beatsPerBar) && info.beatsPerBar > 0
      ? info.beatsPerBar
      : DEFAULT_BEATS_PER_BAR;
  out.bpm = bpm;
  out.beatsPerBar = beatsPerBar;
  out.keyTonic = info.keyTonic ?? DEFAULT_ROOM_MUSIC_KEY_TONIC;
  out.keyMode = info.keyMode ?? DEFAULT_ROOM_MUSIC_KEY_MODE;

  if (!playhead.kind || playhead.audioCurrentTime === null) {
    out.active = false;
    out.beatIndex = 0;
    out.beatPhase = 0;
    out.beatPulse = 0;
    return out;
  }

  const originTime = playhead.patternStartTime ?? playhead.transportStartTime;
  const audibleTime = playhead.audioCurrentTime - playhead.outputLatencySec;
  const elapsedSec = audibleTime - originTime;
  if (!Number.isFinite(elapsedSec) || elapsedSec < 0) {
    out.active = false;
    out.beatIndex = 0;
    out.beatPhase = 0;
    out.beatPulse = 0;
    return out;
  }

  const beatsElapsed = elapsedSec * (bpm / 60);
  const beatIndex = Math.floor(beatsElapsed);
  const beatPhase = beatsElapsed - beatIndex;
  const decay = 1 - beatPhase;

  out.active = true;
  out.beatIndex = beatIndex;
  out.beatPhase = beatPhase;
  // Crisp attack at phase 0, smooth cubic decay across the beat.
  out.beatPulse = decay * decay * decay;
  return out;
}

/**
 * Fallback silent beat clock driven by gameplayNow(scene) when room music is silent/muted,
 * so beat-synced objects pause during gameplay pause/hitstop and remain completable with audio off.
 */
export function sampleFallbackGameplayBeatState(
  gameplayNowMs: number,
  bpm = DEFAULT_BPM,
  out: MusicBeatState = createMusicBeatState(),
): MusicBeatState {
  const safeBpm = Number.isFinite(bpm) && bpm > 0 ? bpm : DEFAULT_BPM;
  const elapsedSec = Math.max(0, gameplayNowMs) / 1000;
  const beatsElapsed = elapsedSec * (safeBpm / 60);
  const beatIndex = Math.floor(beatsElapsed);
  const beatPhase = beatsElapsed - beatIndex;
  const decay = 1 - beatPhase;

  out.active = true;
  out.bpm = safeBpm;
  out.beatIndex = beatIndex;
  out.beatPhase = beatPhase;
  out.beatPulse = decay * decay * decay;
  return out;
}
