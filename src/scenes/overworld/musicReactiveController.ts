import { sharedAudioEngine } from '../../audio/engine';
import { isSwitchBlockInitiallyActive, isSwitchBlockObjectId } from '../../config';
import { bossPhase } from '../../enemies/boss';
import { createMusicBeatState, sampleMusicBeatState, type MusicBeatState } from '../../music/beatClock';
import { globalRoomMusicController, type RoomMusicController } from '../../music/controller';
import { ComboPitchTracker } from '../../music/reactiveAudio';
import { getDevicePerformanceMode } from '../../performance/devicePerformanceMode';
import { prefersReducedMotion } from '../../ui/reducedMotion';
import type { ArcadeObjectBody } from './liveObjects/bodies';
import type { LoadedRoomObject } from './liveObjects/model';

const BEAT_PULSE_SCALE_AMPLITUDE = 0.055;
const FALLBACK_BEAT_MS = 500; // 120 BPM deterministic fallback when room music is silent/muted/suspended.

export interface MusicReactiveFrameContext {
  inPlayMode: boolean;
  inWater: boolean;
  isUrgentTimer: boolean;
  gameplayNowMs?: number;
  currentRoomObjects: readonly LoadedRoomObject[] | null;
}

export function evaluateRhythmSwitchBlock(
  objectId: string,
  division: 1 | 2 | 4,
  beatIndex: number,
  beatPhase: number,
): { enabled: boolean; telegraph: number } {
  const safeBeat = Math.max(0, Math.floor(beatIndex));
  const safePhase = Math.max(0, Math.min(0.999, beatPhase));
  const flipped = (Math.floor(safeBeat / division) % 2) === 1;
  const enabled = isSwitchBlockInitiallyActive(objectId) ? !flipped : flipped;
  const progress = ((safeBeat % division) + safePhase) / division;
  const telegraph = progress >= 0.75 ? (progress - 0.75) / 0.25 : 0;
  return { enabled, telegraph };
}

export class OverworldMusicReactiveController {
  private readonly beatState: MusicBeatState = createMusicBeatState();
  private readonly collectCombo = new ComboPitchTracker(1_600, 7);
  private readonly stompCombo = new ComboPitchTracker(2_000, 7);
  private readonly baseScales = new WeakMap<Phaser.GameObjects.Sprite, { x: number; y: number }>();
  private readonly pulsedSprites = new Set<Phaser.GameObjects.Sprite>();
  private readonly touchedSprites = new Set<Phaser.GameObjects.Sprite>();
  private readonly activeRhythmBlocks = new Set<LoadedRoomObject>();
  private readonly touchedRhythmBlocks = new Set<LoadedRoomObject>();

  constructor(
    private readonly music: RoomMusicController = globalRoomMusicController,
    private readonly isAudioClockRunning: () => boolean = () =>
      this.music !== globalRoomMusicController || sharedAudioEngine.peekContext()?.state === 'running',
  ) {}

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
    this.restoreRhythmBlocks();
    this.music.setUnderwaterMuffle(false);
    this.music.setIntensityBoost(false);
    this.beatState.active = false;
    this.beatState.beatPulse = 0;
  }

  syncFrame(context: MusicReactiveFrameContext): Readonly<MusicBeatState> {
    if (!context.inPlayMode) {
      if (this.pulsedSprites.size > 0 || this.activeRhythmBlocks.size > 0 || this.beatState.active) {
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

    this.syncRhythmBlocks(objects, context.gameplayNowMs ?? 0);

    const allowVisualPulse =
      this.beatState.active
      && this.isAudioClockRunning()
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

  private syncRhythmBlocks(objects: readonly LoadedRoomObject[] | null, gameplayNowMs: number): void {
    this.touchedRhythmBlocks.clear();
    if (objects && objects.length > 0) {
      const useMusicClock = this.beatState.active && this.isAudioClockRunning();
      const fallbackBeats = Math.max(0, gameplayNowMs) / FALLBACK_BEAT_MS;
      const beatIndex = useMusicClock ? this.beatState.beatIndex : Math.floor(fallbackBeats);
      const beatPhase = useMusicClock ? this.beatState.beatPhase : fallbackBeats - Math.floor(fallbackBeats);
      const reducedMotion = prefersReducedMotion();
      for (let i = 0; i < objects.length; i += 1) {
        const obj = objects[i];
        const division = obj.rhythmBeatDivision;
        if (division == null || !isSwitchBlockObjectId(obj.config.id) || !obj.sprite.active) continue;
        const { enabled, telegraph } = evaluateRhythmSwitchBlock(obj.config.id, division, beatIndex, beatPhase);
        this.applyRhythmBlockState(obj, enabled, reducedMotion ? 0 : telegraph);
        this.activeRhythmBlocks.add(obj);
        this.touchedRhythmBlocks.add(obj);
      }
    }
    for (const obj of this.activeRhythmBlocks) {
      if (!this.touchedRhythmBlocks.has(obj)) {
        this.restoreRhythmBlock(obj);
      }
    }
  }

  private applyRhythmBlockState(obj: LoadedRoomObject, enabled: boolean, telegraph: number): void {
    const body = obj.sprite.body as ArcadeObjectBody | null;
    if (body && body.enable !== enabled) {
      body.enable = enabled;
      if (enabled && 'updateFromGameObject' in body) {
        body.updateFromGameObject();
      }
    }
    const alpha = enabled
      ? (telegraph > 0 ? 1 - 0.34 * Math.sin(telegraph * Math.PI) : 1)
      : (0.16 + 0.3 * telegraph);
    obj.sprite.setAlpha(alpha);
  }

  private restoreRhythmBlocks(): void {
    for (const obj of [...this.activeRhythmBlocks]) {
      this.restoreRhythmBlock(obj);
    }
  }

  private restoreRhythmBlock(obj: LoadedRoomObject): void {
    this.activeRhythmBlocks.delete(obj);
    if (!obj.sprite.active) return;
    this.applyRhythmBlockState(obj, isSwitchBlockInitiallyActive(obj.config.id), 0);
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
