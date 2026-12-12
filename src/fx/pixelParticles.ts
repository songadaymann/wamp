import type Phaser from 'phaser';
import { getDevicePerformanceMode } from '../performance/devicePerformanceMode';
import { prefersReducedMotion } from '../ui/reducedMotion';

export interface PixelBurstOptions {
  x: number;
  y: number;
  count: number;
  colors: readonly number[];
  speedMin?: number;
  speedMax?: number;
  angleMin?: number;
  angleMax?: number;
  gravity?: number;
  drag?: number;
  sizeMin?: number;
  sizeMax?: number;
  lifeMsMin?: number;
  lifeMsMax?: number;
  flutter?: boolean;
  /** Skip completely when Reduced Motion is active (default: true). */
  skipOnReducedMotion?: boolean;
}

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  drag: number;
  size: number;
  color: number;
  ageMs: number;
  lifeMs: number;
  flutter: boolean;
  phase: number;
}

const MAX_PIXEL_PARTICLES = 64;
const MAX_STEP_DELTA_MS = 50;

export class PixelParticleController {
  private readonly pool: ParticleSlot[] = Array.from({ length: MAX_PIXEL_PARTICLES }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    gravity: 0,
    drag: 0.98,
    size: 2,
    color: 0xffffff,
    ageMs: 0,
    lifeMs: 300,
    flutter: false,
    phase: 0,
  }));
  private graphics: Phaser.GameObjects.Graphics | null = null;
  private activeCount = 0;
  private subscribed = false;
  private readonly handleUpdate = (_time: number, delta: number): void => {
    this.step(delta);
  };

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly depth = 31,
  ) {}

  getActiveCount(): number {
    return this.activeCount;
  }

  burst(options: PixelBurstOptions): number {
    if (options.skipOnReducedMotion !== false && prefersReducedMotion()) {
      return 0;
    }

    const batterySaver = getDevicePerformanceMode() === 'battery-saver';
    const targetCount = batterySaver
      ? Math.max(1, Math.floor(options.count * 0.45))
      : options.count;
    if (targetCount <= 0 || options.colors.length === 0) {
      return 0;
    }
    if (!this.ensureGraphics()) {
      return 0;
    }

    const speedMin = options.speedMin ?? 45;
    const speedMax = options.speedMax ?? 130;
    const angleMin = options.angleMin ?? 0;
    const angleMax = options.angleMax ?? Math.PI * 2;
    const gravity = options.gravity ?? 260;
    const drag = options.drag ?? 0.96;
    const sizeMin = options.sizeMin ?? 2;
    const sizeMax = options.sizeMax ?? 3;
    const lifeMsMin = options.lifeMsMin ?? 220;
    const lifeMsMax = options.lifeMsMax ?? 460;
    const flutter = options.flutter === true;

    let spawned = 0;
    for (let i = 0; i < this.pool.length && spawned < targetCount; i += 1) {
      const slot = this.pool[i];
      if (slot.active) continue;
      const angle = angleMin + Math.random() * (angleMax - angleMin);
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      slot.active = true;
      slot.x = options.x;
      slot.y = options.y;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = Math.sin(angle) * speed;
      slot.gravity = gravity;
      slot.drag = drag;
      slot.size = Math.round(sizeMin + Math.random() * (sizeMax - sizeMin));
      slot.color = options.colors[Math.floor(Math.random() * options.colors.length)] ?? 0xffffff;
      slot.ageMs = 0;
      slot.lifeMs = lifeMsMin + Math.random() * (lifeMsMax - lifeMsMin);
      slot.flutter = flutter;
      slot.phase = Math.random() * Math.PI * 2;
      this.activeCount += 1;
      spawned += 1;
    }

    if (this.activeCount > 0) {
      this.subscribeUpdate();
      this.render();
    }
    return spawned;
  }

  step(deltaMs: number): void {
    if (this.activeCount <= 0 || !this.graphics) {
      this.unsubscribeUpdate();
      return;
    }

    const clampedMs = Math.min(MAX_STEP_DELTA_MS, Math.max(0, Number.isFinite(deltaMs) ? deltaMs : 16.67));
    const dt = clampedMs / 1000;
    const dragStep = Math.pow(0.96, clampedMs / 16.67);

    for (let i = 0; i < this.pool.length; i += 1) {
      const slot = this.pool[i];
      if (!slot.active) continue;
      slot.ageMs += clampedMs;
      if (slot.ageMs >= slot.lifeMs) {
        slot.active = false;
        this.activeCount -= 1;
        continue;
      }
      slot.vy += slot.gravity * dt;
      const factor = slot.drag === 0.96 ? dragStep : Math.pow(slot.drag, clampedMs / 16.67);
      slot.vx *= factor;
      if (slot.flutter) {
        slot.vx += Math.sin(slot.ageMs * 0.018 + slot.phase) * 12 * dt;
        slot.vy = Math.min(slot.vy, 75);
      }
      slot.x += slot.vx * dt;
      slot.y += slot.vy * dt;
    }

    this.render();
    if (this.activeCount <= 0) {
      this.activeCount = 0;
      this.unsubscribeUpdate();
    }
  }

  destroy(): void {
    this.unsubscribeUpdate();
    for (const slot of this.pool) {
      slot.active = false;
    }
    this.activeCount = 0;
    this.graphics?.destroy();
    this.graphics = null;
  }

  private ensureGraphics(): boolean {
    if (this.graphics?.active) {
      return true;
    }
    if (typeof this.scene?.add?.graphics !== 'function') {
      return false;
    }
    this.graphics = this.scene.add.graphics();
    this.graphics.setDepth(this.depth);
    return true;
  }

  private render(): void {
    const graphics = this.graphics;
    if (!graphics?.active) return;
    graphics.clear();
    if (this.activeCount <= 0) return;

    for (let i = 0; i < this.pool.length; i += 1) {
      const slot = this.pool[i];
      if (!slot.active) continue;
      const lifeRatio = 1 - slot.ageMs / slot.lifeMs;
      const alpha = lifeRatio < 0.35 ? Math.max(0, lifeRatio / 0.35) : 1;
      graphics.fillStyle(slot.color, alpha);
      const half = slot.size * 0.5;
      const height = slot.flutter
        ? Math.max(1, Math.round(slot.size * (0.45 + 0.55 * Math.abs(Math.cos(slot.ageMs * 0.02 + slot.phase)))))
        : slot.size;
      graphics.fillRect(Math.round(slot.x - half), Math.round(slot.y - height * 0.5), slot.size, height);
    }
  }

  private subscribeUpdate(): void {
    if (this.subscribed || typeof this.scene?.events?.on !== 'function') {
      return;
    }
    this.subscribed = true;
    this.scene.events.on('update', this.handleUpdate);
  }

  private unsubscribeUpdate(): void {
    if (!this.subscribed) return;
    this.subscribed = false;
    if (typeof this.scene?.events?.off === 'function') {
      this.scene.events.off('update', this.handleUpdate);
    }
  }
}
