export type MusicDuckChannel = 'video' | 'sting' | 'goal' | 'death';

const UNDERWATER_DRY_HZ = 22_000;
const UNDERWATER_WET_HZ = 750;
export const INTENSITY_DRUMS_BOOST = 1.18;
const INTENSITY_PRESENCE_DB = 2.5;

export class RoomMusicMasterEffects {
  private inputNode: AudioNode | null = null;
  private underwaterFilter: BiquadFilterNode | null = null;
  private presenceFilter: BiquadFilterNode | null = null;
  private underwaterMuffled = false;
  private intensityBoosted = false;
  private effectiveDuck = 1;
  private readonly duckChannels = new Map<MusicDuckChannel, number>();

  getEffectiveDuck(): number {
    return this.effectiveDuck;
  }

  isIntensityBoosted(): boolean {
    return this.intensityBoosted;
  }

  attachToMasterBus(audioContext: AudioContext, bus: GainNode): AudioNode {
    if (this.inputNode) {
      return this.inputNode;
    }
    if (typeof audioContext.createBiquadFilter !== 'function') {
      return bus;
    }

    const lowpass = audioContext.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(
      this.underwaterMuffled ? UNDERWATER_WET_HZ : UNDERWATER_DRY_HZ,
      audioContext.currentTime,
    );
    lowpass.Q.setValueAtTime(1, audioContext.currentTime);

    const presence = audioContext.createBiquadFilter();
    presence.type = 'highshelf';
    presence.frequency.setValueAtTime(2400, audioContext.currentTime);
    presence.gain.setValueAtTime(this.intensityBoosted ? INTENSITY_PRESENCE_DB : 0, audioContext.currentTime);

    lowpass.connect(presence);
    presence.connect(bus);
    this.underwaterFilter = lowpass;
    this.presenceFilter = presence;
    this.inputNode = lowpass;
    return lowpass;
  }

  setDuckChannel(
    channel: MusicDuckChannel,
    multiplier: number,
    rampSec?: number,
  ): { changed: boolean; timeConstant: number } {
    const clamped = Number.isFinite(multiplier) ? Math.min(1, Math.max(0, multiplier)) : 1;
    if (clamped >= 1) {
      this.duckChannels.delete(channel);
    } else {
      this.duckChannels.set(channel, clamped);
    }
    let next = 1;
    for (const value of this.duckChannels.values()) {
      if (value < next) next = value;
    }
    if (this.effectiveDuck === next) {
      return { changed: false, timeConstant: 0.02 };
    }
    const duckingDown = next < this.effectiveDuck;
    this.effectiveDuck = next;
    return { changed: true, timeConstant: rampSec ?? (duckingDown ? 0.05 : 0.16) };
  }

  setUnderwaterMuffle(active: boolean, audioContext: AudioContext | null): boolean {
    if (this.underwaterMuffled === active) {
      return false;
    }
    this.underwaterMuffled = active;
    if (this.underwaterFilter && audioContext) {
      this.underwaterFilter.frequency.setTargetAtTime(
        active ? UNDERWATER_WET_HZ : UNDERWATER_DRY_HZ,
        audioContext.currentTime,
        0.08,
      );
    }
    return true;
  }

  setIntensityBoost(active: boolean, audioContext: AudioContext | null): boolean {
    if (this.intensityBoosted === active) {
      return false;
    }
    this.intensityBoosted = active;
    if (this.presenceFilter && audioContext) {
      this.presenceFilter.gain.setTargetAtTime(
        active ? INTENSITY_PRESENCE_DB : 0,
        audioContext.currentTime,
        0.12,
      );
    }
    return true;
  }
}
