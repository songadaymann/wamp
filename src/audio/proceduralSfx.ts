import { sharedAudioEngine, type AudioEngine } from './engine';
import { globalSfxController } from './sfx';

const PROCEDURAL_SFX_TRIM = 0.42;
const NOTE_WAVEFORM_MAP: Record<'square' | 'triangle' | 'saw', OscillatorType> = {
  square: 'square',
  triangle: 'triangle',
  saw: 'sawtooth',
};

let lastBallThudAt = 0;
let lastBallRollAt = 0;

function scheduleTone(
  engine: AudioEngine,
  type: OscillatorType,
  startFreq: number,
  endFreq: number,
  duration: number,
  gainScale: number,
  volumeMultiplier: number,
  midGainRatio?: number,
): boolean {
  if (engine.hidden || !engine.userInteracted) return false;
  const volume = typeof globalSfxController?.getVolume === 'function' ? globalSfxController.getVolume() : 1;
  const peak = Math.min(0.65, volume * gainScale * volumeMultiplier);
  if (!Number.isFinite(peak) || peak <= 0.004) return false;
  const context = engine.peekContext() ?? engine.getContext();
  if (!context || typeof context.createOscillator !== 'function') return false;
  if (context.state !== 'running') {
    void engine.resume('procedural-sfx');
    return false;
  }
  const destination = engine.getSfxBus();
  if (!destination) return false;

  const start = context.currentTime;
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, start);
  if (endFreq !== startFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peak, start + 0.007);
  if (midGainRatio) gain.gain.exponentialRampToValueAtTime(peak * midGainRatio, start + 0.08);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(destination);
  osc.start(start);
  osc.stop(start + duration + 0.012);
  osc.onended = () => {
    try { osc.disconnect(); } catch { void 0; }
    try { gain.disconnect(); } catch { void 0; }
  };
  return true;
}

export function playBallThudSfx(
  impactSpeedPxPerSec: number,
  volumeMultiplier = 1,
  engine: AudioEngine = sharedAudioEngine,
): boolean {
  const nowMs = performance.now();
  if (nowMs - lastBallThudAt < 75) return false;
  const strength = Math.min(1, Math.max(0.18, impactSpeedPxPerSec / 320));
  if (!scheduleTone(engine, 'triangle', 118 + strength * 42, 38, 0.09 + strength * 0.05, PROCEDURAL_SFX_TRIM * strength, volumeMultiplier)) {
    return false;
  }
  lastBallThudAt = nowMs;
  return true;
}

export function playBallRollTickSfx(
  speedPxPerSec: number,
  volumeMultiplier = 1,
  engine: AudioEngine = sharedAudioEngine,
): boolean {
  const absSpeed = Math.abs(speedPxPerSec);
  if (absSpeed < 55) return false;
  const nowMs = performance.now();
  const minInterval = Math.max(55, 95 - Math.min(40, (absSpeed - 55) * 0.16));
  if (nowMs - lastBallRollAt < minInterval) return false;
  const strength = Math.min(1, (absSpeed - 55) / 260);
  const startFreq = 72 + strength * 36 + (Math.random() - 0.5) * 8;
  if (!scheduleTone(engine, 'sine', startFreq, 44, 0.042, Math.min(0.24, PROCEDURAL_SFX_TRIM * (0.14 + strength * 0.34)), volumeMultiplier)) {
    return false;
  }
  lastBallRollAt = nowMs;
  return true;
}

export function playMusicalNoteSfx(
  frequencyHz: number,
  instrument: 'square' | 'triangle' | 'saw' = 'triangle',
  volumeMultiplier = 1,
  engine: AudioEngine = sharedAudioEngine,
): boolean {
  if (!Number.isFinite(frequencyHz) || frequencyHz < 40 || frequencyHz > 4200) return false;
  const trim = instrument === 'triangle' ? 0.52 : instrument === 'square' ? 0.28 : 0.24;
  return scheduleTone(engine, NOTE_WAVEFORM_MAP[instrument] ?? 'triangle', frequencyHz, frequencyHz, 0.24, trim, volumeMultiplier, 0.42);
}
