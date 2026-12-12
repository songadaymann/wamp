import { bossPhase } from '../../enemies/boss';
import { createMusicBeatState, sampleMusicBeatState, type MusicBeatState } from '../../music/beatClock';
import { globalRoomMusicController, type RoomMusicController } from '../../music/controller';
import { ComboPitchTracker } from '../../music/reactiveAudio';
import { getDevicePerformanceMode } from '../../performance/devicePerformanceMode';
import { prefersReducedMotion } from '../../ui/reducedMotion';
import type { LoadedRoomObject } from './liveObjects/model';

const BEAT_PULSE_SCALE_AMPLITUDE = 0.055;

export interface MusicReactiveFrameContext {
  inPlayMode: boolean;
  inWater: boolean;
  isUrgentTimer: boolean;
  currentRoomObjects: readonly LoadedRoomObject[] | null;
}

export class OverworldMusicReactiveController {
  private readonly beatState: MusicBeatState = createMusicBeatState();
  private readonly collectCombo = new ComboPitchTracker(1_600, 7);
  private readonly stompCombo = new ComboPitchTracker(2_000, 7);
  private readonly baseScales = new WeakMap<Phaser.GameObjects.Sprite, { x: number; y: number }>();
  private readonly pulsedSprites = new Set<Phaser.GameObjects.Sprite>();
  private readonly touchedSprites = new Set<Phaser.GameObjects.Sprite>();

  constructor(private readonly music: RoomMusicController = globalRoomMusicController) {}

  getBeatState(): Readonly<MusicBeatState> {
    return this.beatState;
  }

  nextCollectPlaybackRate(nowMs: number): number {
    return this.collectCombo.advance(nowMs, this.beatState.keyTonic, this.beatState.keyMode).playbackRateMultiplier;
  }

  nextStompPlaybackRate(nowMs: number): number {
    return this.stompCombo.advance(nowMs, this.beatState.keyTonic, this.beatState.keyMode).playbackRateMultiplier;
  }

  reset(): void {
    this.collectCombo.reset();
    this.stompCombo.reset();
    this.restorePulsedSprites();
    this.music.setUnderwaterMuffle(false);
    this.music.setIntensityBoost(false);
    this.beatState.active = false;
    this.beatState.beatPulse = 0;
  }

  syncFrame(context: MusicReactiveFrameContext): Readonly<MusicBeatState> {
    if (!context.inPlayMode) {
      if (this.pulsedSprites.size > 0 || this.beatState.active) {
        this.reset();
      } else {
        this.music.setUnderwaterMuffle(false);
        this.music.setIntensityBoost(false);
      }
      return this.beatState;
    }

    sampleMusicBeatState(this.music.getPlayheadInfo(), this.music.getBeatClockInfo(), this.beatState);
    this.music.setUnderwaterMuffle(context.inWater);

    let bossInPhase2 = false;
    const objects = context.currentRoomObjects;
    if (objects) {
      for (let i = 0; i < objects.length; i += 1) {
        const obj = objects[i];
        if (obj.runtime.boss && obj.runtime.boss.health > 0 && obj.sprite.active && bossPhase(obj.runtime.boss) === 2) {
          bossInPhase2 = true;
          break;
        }
      }
    }
    this.music.setIntensityBoost(context.isUrgentTimer || bossInPhase2);

    const allowVisualPulse =
      this.beatState.active
      && !prefersReducedMotion()
      && getDevicePerformanceMode() !== 'battery-saver'
      && objects !== null
      && objects.length > 0;

    if (!allowVisualPulse) {
      if (this.pulsedSprites.size > 0) {
        this.restorePulsedSprites();
      }
      return this.beatState;
    }

    const scaleFactor = 1 + this.beatState.beatPulse * BEAT_PULSE_SCALE_AMPLITUDE;
    this.touchedSprites.clear();
    for (let i = 0; i < objects.length; i += 1) {
      const obj = objects[i];
      if (!obj.sprite.active || !obj.sprite.visible) continue;
      const isPulseTarget =
        obj.config.category === 'collectible'
        || obj.config.id === 'bounce_pad';
      if (!isPulseTarget) continue;
      let base = this.baseScales.get(obj.sprite);
      if (!base) {
        base = { x: obj.sprite.scaleX, y: obj.sprite.scaleY };
        this.baseScales.set(obj.sprite, base);
      }
      obj.sprite.setScale(base.x * scaleFactor, base.y * scaleFactor);
      this.pulsedSprites.add(obj.sprite);
      this.touchedSprites.add(obj.sprite);
    }

    for (const sprite of this.pulsedSprites) {
      if (!this.touchedSprites.has(sprite)) {
        this.restoreSprite(sprite);
      }
    }

    return this.beatState;
  }

  private restorePulsedSprites(): void {
    for (const sprite of [...this.pulsedSprites]) {
      this.restoreSprite(sprite);
    }
  }

  private restoreSprite(sprite: Phaser.GameObjects.Sprite): void {
    this.pulsedSprites.delete(sprite);
    if (!sprite.active) return;
    const base = this.baseScales.get(sprite);
    if (base) {
      sprite.setScale(base.x, base.y);
    }
  }
}
