import { sharedAudioEngine, type AudioEngine } from './engine';
import { globalSfxController } from './sfx';

const PROCEDURAL_SFX_TRIM = 0.42;
const BALL_THUD_COOLDOWN_MS = 75;
const BALL_ROLL_COOLDOWN_MS = 95;

let lastBallThudAt = 0;
let lastBallRollAt = 0;

function canSynthesize(engine: AudioEngine): { context: AudioContext; destination: GainNode; volume: number } | null {
  if (engine.hidden || !engine.userInteracted) {
    return null;
  }
  const volume = typeof globalSfxController?.getVolume === 'function' ? globalSfxController.getVolume() : 1;
  if (volume <= 0) {
    return null;
  }
  const context = engine.peekContext();
  if (!context || context.state !== 'running' || typeof context.createOscillator !== 'function') {
    return null;
  }
  const destination = engine.getSfxBus();
  if (!destination) {
    return null;
  }
  return { context, destination, volume };
}

export function playBallThudSfx(
  impactSpeedPxPerSec: number,
  volumeMultiplier = 1,
  engine: AudioEngine = sharedAudioEngine,
): boolean {
  const nowMs = performance.now();
  if (nowMs - lastBallThudAt < BALL_THUD_COOLDOWN_MS) {
    return false;
  }
  const active = canSynthesize(engine);
  if (!active) {
    return false;
  }
  const strength = Math.min(1, Math.max(0.18, impactSpeedPxPerSec / 320));
  const peakGain = Math.min(0.65, active.volume * PROCEDURAL_SFX_TRIM * strength * volumeMultiplier);
  if (peakGain <= 0.005) {
    return false;
  }
  lastBallThudAt = nowMs;

  const { context, destination } = active;
  const start = context.currentTime;
  const duration = 0.09 + strength * 0.05;

  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(118 + strength * 42, start);
  osc.frequency.exponentialRampToValueAtTime(38, start + duration);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peakGain, start + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(destination);
  osc.start(start);
  osc.stop(start + duration + 0.01);
  osc.onended = () => {
    try { osc.disconnect(); } catch { void 0; }
    try { gain.disconnect(); } catch { void 0; }
  };
  return true;
}

export function playBallRollTickSfx(
  speedPxPerSec: number,
  volumeMultiplier = 1,
  engine: AudioEngine = sharedAudioEngine,
): boolean {
  const absSpeed = Math.abs(speedPxPerSec);
  if (absSpeed < 55) {
    return false;
  }
  const nowMs = performance.now();
  const minInterval = Math.max(55, BALL_ROLL_COOLDOWN_MS - Math.min(40, (absSpeed - 55) * 0.16));
  if (nowMs - lastBallRollAt < minInterval) {
    return false;
  }
  const active = canSynthesize(engine);
  if (!active) {
    return false;
  }
  const strength = Math.min(1, (absSpeed - 55) / 260);
  const peakGain = Math.min(0.24, active.volume * PROCEDURAL_SFX_TRIM * (0.14 + strength * 0.34) * volumeMultiplier);
  if (peakGain <= 0.004) {
    return false;
  }
  lastBallRollAt = nowMs;

  const { context, destination } = active;
  const start = context.currentTime;
  const duration = 0.042;
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(72 + strength * 36 + (Math.random() - 0.5) * 8, start);
  osc.frequency.exponentialRampToValueAtTime(44, start + duration);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peakGain, start + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(destination);
  osc.start(start);
  osc.stop(start + duration + 0.01);
  osc.onended = () => {
    try { osc.disconnect(); } catch { void 0; }
    try { gain.disconnect(); } catch { void 0; }
  };
  return true;
}
