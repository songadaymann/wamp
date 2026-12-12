import Phaser from 'phaser';
import { playBallRollTickSfx, playBallThudSfx } from '../audio/proceduralSfx';
import { playSfx, type SfxCue, type SfxPlaybackOptions } from '../audio/sfx';
import { globalRoomMusicController } from '../music/controller';
import { FX_ANIMATION_KEYS } from './manifest';
import { PixelParticleController } from './pixelParticles';
import { getDevicePerformanceMode } from '../performance/devicePerformanceMode';
import { playHaptic } from '../feedback/haptics';
import { prefersReducedMotion } from '../ui/reducedMotion';

type GoalFxKind = 'start' | 'checkpoint' | 'success' | 'fail' | 'abandon';

const CONFETTI_COLORS = [0xffd27a, 0xff6b8b, 0x7de5ff, 0x8ef5a8, 0xffffff, 0xffad42] as const;
const COIN_SPARK_COLORS = [0xffe599, 0xffd27a, 0xffffff] as const;
const HIT_SPARK_COLORS = [0xfff0b3, 0xffad42, 0xffffff] as const;
const BOMB_DEBRIS_COLORS = [0xffad42, 0xff6b4a, 0xffe599, 0x5c4b45] as const;
const SWORD_SPARK_COLORS = [0x9fffe5, 0x9deaff, 0xffffff] as const;
const BOSS_PHASE2_COLORS = [0xffad42, 0xff6b4a, 0xffe599, 0xffffff] as const;
const DUST_SPECK_COLORS = [0xe8e0d0, 0xc7bfb0, 0xffffff] as const;

interface SceneFxControllerOptions {
  scene: Phaser.Scene;
}

export class SceneFxController {
  private readonly displayObjects = new Set<Phaser.GameObjects.GameObject>();
  private readonly particles: PixelParticleController;

  constructor(private readonly options: SceneFxControllerOptions) {
    this.particles = new PixelParticleController(options.scene, 31);
  }

  destroy(): void {
    this.particles.destroy();
    for (const object of this.displayObjects) {
      object.destroy();
    }
    this.displayObjects.clear();
  }

  playCollectFx(
    x: number,
    y: number,
    scoreDelta: number,
    cue: SfxCue = 'collect',
    playbackOptions?: SfxPlaybackOptions | null
  ): void {
    playHaptic('collect');
    this.playAnimatedFx(FX_ANIMATION_KEYS['coin-collect'], x, y - 8, {
      scale: 1.4,
      depth: 29,
    });
    this.playAnimatedFx(FX_ANIMATION_KEYS.shine, x, y - 10, {
      scale: 2,
      alpha: 0.8,
      depth: 28,
    });
    this.particles.burst({
      x,
      y: y - 8,
      count: 6,
      colors: COIN_SPARK_COLORS,
      speedMin: 35,
      speedMax: 95,
      angleMin: -Math.PI,
      angleMax: 0,
      gravity: 160,
      sizeMin: 2,
      sizeMax: 3,
      lifeMsMin: 180,
      lifeMsMax: 340,
    });
    this.spawnScorePopup(`+${scoreDelta}`, x, y - 18, '#ffe599');
    if (playbackOptions !== null) {
      playSfx(cue, playbackOptions);
    }
  }

  playEnemyKillFx(x: number, y: number, playbackOptions?: SfxPlaybackOptions | null): void {
    this.playAnimatedFx(FX_ANIMATION_KEYS.hit, x, y - 8, {
      scale: 1.6,
      depth: 29,
    });
    this.playAnimatedFx(FX_ANIMATION_KEYS.dust, x, y - 2, {
      scale: 1.2,
      depth: 28,
    });
    this.spawnFlash(x, y - 8, 28, 0xfff0b3, 0.3);
    this.particles.burst({
      x,
      y: y - 8,
      count: 9,
      colors: HIT_SPARK_COLORS,
      speedMin: 55,
      speedMax: 150,
      gravity: 240,
      sizeMin: 2,
      sizeMax: 3,
      lifeMsMin: 200,
      lifeMsMax: 380,
    });
    if (playbackOptions !== null) {
      playSfx('enemy-kill', playbackOptions);
    }
  }

  playPlayerDeathFx(x: number, y: number): void {
    playHaptic('damage');
    this.playAnimatedFx(FX_ANIMATION_KEYS.hit, x, y - 16, {
      scale: 1.6,
      depth: 30,
      tint: 0xff6b6b,
    });
    this.playAnimatedFx(FX_ANIMATION_KEYS.dust, x, y - 10, {
      scale: 1.3,
      depth: 29,
      tint: 0xff8b8b,
    });
    this.spawnRing(x, y - 10, 0xff6b6b);
    this.particles.burst({
      x,
      y: y - 12,
      count: 12,
      colors: [0xff6b6b, 0xffa8a8, 0xffffff],
      speedMin: 60,
      speedMax: 165,
      gravity: 280,
      sizeMin: 2,
      sizeMax: 3,
      lifeMsMin: 240,
      lifeMsMax: 440,
    });
    playSfx('player-death', {
      onStart: () => globalRoomMusicController.setDuckChannel('death', 0.45),
      onEnd: () => globalRoomMusicController.setDuckChannel('death', 1),
    });
  }

  playBounceFx(
    x: number,
    y: number,
    playbackOptions?: SfxPlaybackOptions | null,
    cue: SfxCue | null = 'bounce'
  ): void {
    this.playAnimatedFx(FX_ANIMATION_KEYS.boing, x, y - 4, {
      scale: 1.2,
      depth: 28,
    });
    this.spawnFlash(x, y - 4, 24, 0x9deaff, 0.22);
    this.particles.burst({
      x,
      y: y - 6,
      count: 6,
      colors: SWORD_SPARK_COLORS,
      speedMin: 45,
      speedMax: 115,
      angleMin: -Math.PI * 0.85,
      angleMax: -Math.PI * 0.15,
      gravity: 190,
      sizeMin: 2,
      sizeMax: 2,
      lifeMsMin: 180,
      lifeMsMax: 320,
    });
    if (cue && playbackOptions !== null) {
      playSfx(cue, playbackOptions);
    }
  }

  playBombExplosionFx(x: number, y: number, playbackOptions?: SfxPlaybackOptions | null): void {
    this.playAnimatedFx(FX_ANIMATION_KEYS['bomb-explosion'], x, y - 10, {
      scale: 1.4,
      depth: 30,
    });
    this.playAnimatedFx(FX_ANIMATION_KEYS.dust, x, y - 4, {
      scale: 1.1,
      depth: 29,
      tint: 0xffd27a,
    });
    this.spawnFlash(x, y - 8, 30, 0xffd27a, 0.28);
    this.spawnRing(x, y - 10, 0xffad42);
    this.particles.burst({
      x,
      y: y - 8,
      count: 16,
      colors: BOMB_DEBRIS_COLORS,
      speedMin: 70,
      speedMax: 195,
      gravity: 340,
      sizeMin: 2,
      sizeMax: 4,
      lifeMsMin: 260,
      lifeMsMax: 520,
    });
    if (playbackOptions !== null) {
      playSfx('enemy-kill', playbackOptions);
    }
  }

  playJumpDustFx(x: number, y: number, facing: number): void {
    playHaptic('jump');
    this.playAnimatedFx(FX_ANIMATION_KEYS['player-jump-dust'], x, y - 2, {
      scale: 1.1,
      depth: 26,
      flipX: facing < 0,
      originY: 1,
    });
    playSfx('jump');
  }

  playLandingDustFx(x: number, y: number, facing: number): void {
    this.playAnimatedFx(FX_ANIMATION_KEYS['player-landing-dust'], x, y - 1, {
      scale: 1.1,
      depth: 26,
      flipX: facing < 0,
      originY: 1,
    });
    playSfx('land');
  }

  playWalkDustFx(x: number, y: number, facing: number): void {
    if (prefersReducedMotion() || getDevicePerformanceMode() === 'battery-saver') return;
    this.playAnimatedFx(FX_ANIMATION_KEYS['walk-dust'], x - facing * 4, y - 1, {
      scale: 0.9,
      alpha: 0.72,
      depth: 25,
      flipX: facing < 0,
      originY: 1,
    });
  }

  playRunDustFx(x: number, y: number, facing: number, skid = false): void {
    if (prefersReducedMotion() || getDevicePerformanceMode() === 'battery-saver') return;
    const key = skid
      ? FX_ANIMATION_KEYS['player-run-dust-front']
      : FX_ANIMATION_KEYS['player-run-dust-back'];
    this.playAnimatedFx(key, x - facing * (skid ? -4 : 5), y - 1, {
      scale: skid ? 1.05 : 0.92,
      alpha: skid ? 0.85 : 0.72,
      depth: 26,
      flipX: facing < 0,
      originY: 1,
    });
  }

  playSwordSlashFx(x: number, y: number, facing: number, downward = false): void {
    this.playAnimatedFx(FX_ANIMATION_KEYS.hit, x + (downward ? 0 : facing * 10), y - (downward ? -6 : 6), {
      scale: downward ? 1.35 : 1.2,
      depth: 29,
      flipX: facing < 0,
    });
    this.spawnFlash(x + (downward ? 0 : facing * 8), y - 4, 18, 0xfff0b3, 0.18);
    const angleCenter = downward ? Math.PI * 0.5 : facing > 0 ? 0 : Math.PI;
    this.particles.burst({
      x: x + (downward ? 0 : facing * 14),
      y: y + (downward ? 12 : -4),
      count: 6,
      colors: SWORD_SPARK_COLORS,
      speedMin: 60,
      speedMax: 145,
      angleMin: angleCenter - 0.65,
      angleMax: angleCenter + 0.65,
      gravity: 110,
      sizeMin: 2,
      sizeMax: 2,
      lifeMsMin: 130,
      lifeMsMax: 240,
    });
    playSfx('sword-slash');
  }

  playMuzzleFlashFx(x: number, y: number, facing: number): void {
    this.playAnimatedFx(FX_ANIMATION_KEYS['player-muzzle-flash'], x, y, {
      scale: 1,
      depth: 29,
      flipX: facing < 0,
    });
    // Brass shell casing pop arcing behind the muzzle.
    const backAngle = facing > 0 ? -Math.PI * 0.72 : -Math.PI * 0.28;
    this.particles.burst({
      x: x - facing * 6,
      y: y - 1,
      count: 2,
      colors: [0xffd27a, 0xffe599],
      speedMin: 50,
      speedMax: 85,
      angleMin: backAngle - 0.2,
      angleMax: backAngle + 0.2,
      gravity: 340,
      sizeMin: 2,
      sizeMax: 2,
      lifeMsMin: 220,
      lifeMsMax: 340,
    });
    playSfx('gun-shot');
  }

  playBulletImpactFx(x: number, y: number): void {
    this.playAnimatedFx(FX_ANIMATION_KEYS['player-bullet-impact'], x, y, {
      scale: 0.95,
      depth: 29,
    });
    this.spawnFlash(x, y, 12, 0x9deaff, 0.2);
    this.particles.burst({
      x,
      y,
      count: 5,
      colors: SWORD_SPARK_COLORS,
      speedMin: 45,
      speedMax: 120,
      gravity: 180,
      sizeMin: 2,
      sizeMax: 2,
      lifeMsMin: 140,
      lifeMsMax: 260,
    });
    playSfx('bullet-impact');
  }

  playBossHitFx(x: number, y: number, playbackOptions?: SfxPlaybackOptions | null): void {
    this.playAnimatedFx(FX_ANIMATION_KEYS.hit, x, y - 10, {
      scale: 1.5,
      depth: 30,
      tint: 0xffdd99,
    });
    this.spawnFlash(x, y - 10, 24, 0xffdd99, 0.34);
    this.particles.burst({
      x,
      y: y - 10,
      count: 8,
      colors: HIT_SPARK_COLORS,
      speedMin: 65,
      speedMax: 165,
      gravity: 220,
      sizeMin: 2,
      sizeMax: 3,
      lifeMsMin: 180,
      lifeMsMax: 340,
    });
    if (playbackOptions !== null) {
      playSfx('enemy-hit', playbackOptions);
    }
  }

  playBossPhase2Fx(x: number, y: number, playbackOptions?: SfxPlaybackOptions | null): void {
    this.playAnimatedFx(FX_ANIMATION_KEYS.hit, x, y - 12, {
      scale: 2.0,
      depth: 31,
      tint: 0xffad42,
    });
    this.spawnFlash(x, y - 12, 36, 0xffad42, 0.4);
    this.spawnRing(x, y - 12, 0xffad42);
    this.particles.burst({
      x,
      y: y - 12,
      count: 18,
      colors: BOSS_PHASE2_COLORS,
      speedMin: 80,
      speedMax: 210,
      gravity: 190,
      sizeMin: 2,
      sizeMax: 4,
      lifeMsMin: 260,
      lifeMsMax: 520,
    });
    if (playbackOptions !== null) {
      playSfx('enemy-kill', { ...(playbackOptions ?? {}), playbackRateMultiplier: 0.78 });
    }
  }

  playBossDefeatFx(x: number, y: number, playbackOptions?: SfxPlaybackOptions | null): void {
    this.playAnimatedFx(FX_ANIMATION_KEYS['bomb-explosion'], x, y - 12, {
      scale: 1.75,
      depth: 31,
    });
    this.playAnimatedFx(FX_ANIMATION_KEYS.shine, x, y - 16, {
      scale: 2.8,
      depth: 30,
      alpha: 0.92,
    });
    this.spawnRing(x, y - 12, 0xffd27a);
    this.particles.burst({
      x,
      y: y - 14,
      count: 24,
      colors: CONFETTI_COLORS,
      speedMin: 75,
      speedMax: 220,
      gravity: 180,
      sizeMin: 2,
      sizeMax: 4,
      lifeMsMin: 380,
      lifeMsMax: 780,
      flutter: true,
    });
    if (playbackOptions !== null) {
      playSfx('enemy-kill', playbackOptions);
    }
  }

  playBallImpactFx(x: number, y: number, impactSpeed: number, volumeMultiplier = 1): void {
    playBallThudSfx(impactSpeed, volumeMultiplier);
    if (impactSpeed < 75) return;
    this.particles.burst({
      x,
      y,
      count: Math.min(8, Math.max(3, Math.round(impactSpeed / 55))),
      colors: DUST_SPECK_COLORS,
      speedMin: 35,
      speedMax: 95,
      gravity: 240,
      sizeMin: 2,
      sizeMax: 3,
      lifeMsMin: 160,
      lifeMsMax: 320,
    });
  }

  playBallRollDustFx(x: number, y: number, speed: number, volumeMultiplier = 1): void {
    playBallRollTickSfx(speed, volumeMultiplier);
    if (Math.abs(speed) < 95) return;
    this.particles.burst({
      x,
      y,
      count: 2,
      colors: DUST_SPECK_COLORS,
      speedMin: 18,
      speedMax: 48,
      angleMin: -Math.PI * 0.85,
      angleMax: -Math.PI * 0.15,
      gravity: 150,
      sizeMin: 2,
      sizeMax: 2,
      lifeMsMin: 150,
      lifeMsMax: 260,
    });
  }

  playSlopeSlideDustFx(x: number, y: number, slideDir: number): void {
    const backAngle = slideDir >= 0 ? -Math.PI * 0.78 : -Math.PI * 0.22;
    this.particles.burst({
      x,
      y: y - 1,
      count: 2,
      colors: DUST_SPECK_COLORS,
      speedMin: 30,
      speedMax: 75,
      angleMin: backAngle - 0.35,
      angleMax: backAngle + 0.35,
      gravity: 180,
      sizeMin: 2,
      sizeMax: 2,
      lifeMsMin: 140,
      lifeMsMax: 260,
    });
  }

  playNoteSparkleFx(x: number, y: number, color = 0x7de5ff): void {
    this.particles.burst({
      x,
      y: y - 8,
      count: 8,
      colors: [color, 0xffffff, 0xffe599],
      speedMin: 40,
      speedMax: 110,
      angleMin: -Math.PI * 0.9,
      angleMax: -Math.PI * 0.1,
      gravity: 110,
      sizeMin: 2,
      sizeMax: 3,
      lifeMsMin: 240,
      lifeMsMax: 460,
      flutter: true,
    });
  }

  playGoalFx(kind: GoalFxKind, x: number, y: number, cueOverride?: SfxCue | null): void {
    const playGoalCue = (fallbackCue: SfxCue, duckChannel?: 'goal'): void => {
      if (cueOverride === null) {
        return;
      }
      if (duckChannel) {
        playSfx(cueOverride ?? fallbackCue, {
          onStart: () => globalRoomMusicController.setDuckChannel(duckChannel, 0.4),
          onEnd: () => globalRoomMusicController.setDuckChannel(duckChannel, 1),
        });
        return;
      }
      playSfx(cueOverride ?? fallbackCue);
    };

    switch (kind) {
      case 'start':
        this.playAnimatedFx(FX_ANIMATION_KEYS.shine, x, y - 20, {
          scale: 2.2,
          depth: 30,
          alpha: 0.9,
        });
        playGoalCue('goal-start');
        break;
      case 'checkpoint':
        this.playAnimatedFx(FX_ANIMATION_KEYS['shine-white'], x, y - 20, {
          scale: 2.4,
          depth: 30,
          alpha: 0.95,
        });
        this.spawnRing(x, y - 12, 0x7de5ff);
        this.particles.burst({
          x,
          y: y - 14,
          count: 10,
          colors: [0x7de5ff, 0xffffff, 0x9fffe5],
          speedMin: 50,
          speedMax: 135,
          angleMin: -Math.PI,
          angleMax: 0,
          gravity: 160,
          sizeMin: 2,
          sizeMax: 3,
          lifeMsMin: 240,
          lifeMsMax: 460,
        });
        playGoalCue('goal-checkpoint');
        break;
      case 'success':
        playHaptic('goal');
        this.playAnimatedFx(FX_ANIMATION_KEYS['bomb-explosion'], x, y - 16, {
          scale: 1.5,
          depth: 31,
        });
        this.playAnimatedFx(FX_ANIMATION_KEYS.shine, x, y - 20, {
          scale: 3,
          depth: 30,
          alpha: 0.9,
        });
        this.spawnRing(x, y - 14, 0xffd27a);
        this.particles.burst({
          x,
          y: y - 18,
          count: 28,
          colors: CONFETTI_COLORS,
          speedMin: 70,
          speedMax: 210,
          angleMin: -Math.PI * 0.92,
          angleMax: -Math.PI * 0.08,
          gravity: 185,
          drag: 0.97,
          sizeMin: 2,
          sizeMax: 4,
          lifeMsMin: 520,
          lifeMsMax: 1050,
          flutter: true,
        });
        playGoalCue('goal-success', 'goal');
        break;
      case 'fail':
      case 'abandon':
        if (kind === 'fail') playHaptic('damage');
        this.playAnimatedFx(FX_ANIMATION_KEYS.hit, x, y - 16, {
          scale: 1.4,
          depth: 30,
          tint: 0xff6b6b,
        });
        this.playAnimatedFx(FX_ANIMATION_KEYS.dust, x, y - 10, {
          scale: 1.1,
          depth: 29,
          tint: 0xff8b8b,
        });
        this.spawnRing(x, y - 10, 0xff6b6b);
        playGoalCue(kind === 'abandon' ? 'challenge-abandon' : 'goal-fail');
        break;
      default:
        break;
    }
  }

  private playAnimatedFx(
    animationKey: string,
    x: number,
    y: number,
    options: {
      depth?: number;
      scale?: number;
      alpha?: number;
      tint?: number;
      flipX?: boolean;
      originX?: number;
      originY?: number;
    } = {},
  ): Phaser.GameObjects.Sprite {
    const animation = this.options.scene.anims.get(animationKey);
    const firstFrame = animation?.frames[0];
    const sprite = this.options.scene.add.sprite(
      x,
      y,
      firstFrame?.textureKey ?? '__MISSING',
      firstFrame?.textureFrame
    );
    sprite.setDepth(options.depth ?? 26);
    sprite.setScale(options.scale ?? 1);
    sprite.setAlpha(options.alpha ?? 1);
    sprite.setFlipX(Boolean(options.flipX));
    sprite.setOrigin(options.originX ?? 0.5, options.originY ?? 0.5);
    if (options.tint !== undefined) {
      sprite.setTint(options.tint);
    }
    this.track(sprite);
    sprite.play(animationKey);
    sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
      sprite.destroy();
    });
    return sprite;
  }

  private spawnScorePopup(text: string, x: number, y: number, color: string): void {
    // Battery Saver skips the floating score text; the score itself still updates (F011).
    if (getDevicePerformanceMode() === 'battery-saver') return;
    const label = this.options.scene.add.text(x, y, text, {
      fontFamily: 'Courier New',
      fontSize: '12px',
      color,
      stroke: '#050505',
      strokeThickness: 3,
    });
    label.setOrigin(0.5);
    label.setDepth(32);
    this.track(label);
    this.options.scene.tweens.add({
      targets: label,
      y: y - 18,
      alpha: 0,
      duration: 460,
      ease: 'Quad.easeOut',
      onComplete: () => {
        label.destroy();
      },
    });
  }

  private spawnFlash(x: number, y: number, radius: number, color: number, alpha: number): void {
    const flash = this.options.scene.add.circle(x, y, radius, color, alpha);
    flash.setDepth(27);
    this.track(flash);
    this.options.scene.tweens.add({
      targets: flash,
      scaleX: 1.35,
      scaleY: 1.35,
      alpha: 0,
      duration: 180,
      ease: 'Quad.easeOut',
      onComplete: () => {
        flash.destroy();
      },
    });
  }

  private spawnRing(x: number, y: number, color: number): void {
    const ring = this.options.scene.add.circle(x, y, 14);
    ring.setDepth(27);
    ring.setStrokeStyle(2, color, 0.88);
    this.track(ring);
    this.options.scene.tweens.add({
      targets: ring,
      scaleX: 2.1,
      scaleY: 2.1,
      alpha: 0,
      duration: 260,
      ease: 'Quad.easeOut',
      onComplete: () => {
        ring.destroy();
      },
    });
  }

  private track<T extends Phaser.GameObjects.GameObject>(object: T): T {
    this.displayObjects.add(object);
    object.once(Phaser.GameObjects.Events.DESTROY, () => {
      this.displayObjects.delete(object);
    });
    return object;
  }
}
