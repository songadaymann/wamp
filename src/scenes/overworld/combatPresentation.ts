import Phaser from 'phaser';

export type CombatPresentationSource = 'sword' | 'gun';
export type CombatPresentationOwner = 'local' | 'remote';

export interface CombatPresentationEvent {
  id: string;
  owner: CombatPresentationOwner;
  source: CombatPresentationSource;
  x: number;
  y: number;
  facing: -1 | 1;
  startedAt: number;
  durationMs: number;
  effectX: number;
  effectY: number;
  downward: boolean;
  projectile: {
    x: number;
    y: number;
    velocityX: number;
    lifetimeMs: number;
  } | null;
}

export interface CombatPresentationOptions {
  autoUpdateProjectile?: boolean;
}

export interface PresentedProjectile {
  id: string;
  owner: CombatPresentationOwner;
  rect: Phaser.GameObjects.Rectangle;
  trail?: Phaser.GameObjects.Rectangle;
  startX: number;
  startY: number;
  velocityX: number;
  createdAt: number;
  expiresAt: number;
  autoUpdate: boolean;
}

interface PresentedSwordBlade {
  id: string;
  owner: CombatPresentationOwner;
  container: Phaser.GameObjects.Container;
}

interface OverworldCombatPresentationControllerHost {
  scene: Phaser.Scene;
  getLocalTime?: () => number;
  playSwordSlashFx(x: number, y: number, facing: -1 | 1, downward: boolean): void;
  playMuzzleFlashFx(x: number, y: number, facing: -1 | 1): void;
}

export class OverworldCombatPresentationController {
  private readonly projectiles = new Map<string, PresentedProjectile>();
  private readonly swordBlades = new Map<string, PresentedSwordBlade>();

  constructor(private readonly host: OverworldCombatPresentationControllerHost) {}

  present(
    event: CombatPresentationEvent,
    options: CombatPresentationOptions = {},
  ): PresentedProjectile | null {
    if (event.source === 'sword') {
      this.spawnSwordBlade(event);
      this.host.playSwordSlashFx(event.effectX, event.effectY, event.facing, event.downward);
      return null;
    }

    this.host.playMuzzleFlashFx(event.effectX, event.effectY, event.facing);
    if (!event.projectile) {
      return null;
    }

    const projectile = this.spawnProjectile(event, options.autoUpdateProjectile === true);
    return projectile;
  }

  update(now = Date.now()): void {
    for (const projectile of [...this.projectiles.values()]) {
      const projectileNow = projectile.owner === 'local' ? this.host.getLocalTime?.() ?? now : now;
      if (!projectile.rect.active || projectileNow >= projectile.expiresAt) {
        this.destroyProjectile(projectile);
        continue;
      }

      if (projectile.autoUpdate) {
        const elapsedSeconds = Math.max(0, projectileNow - projectile.createdAt) / 1000;
        projectile.rect.setPosition(
          projectile.startX + projectile.velocityX * elapsedSeconds,
          projectile.startY,
        );
      }

      if (projectile.trail?.active) {
        const dir = projectile.velocityX >= 0 ? 1 : -1;
        projectile.trail.setPosition(projectile.rect.x - dir * 10, projectile.rect.y);
      }
    }
  }

  getProjectileCount(): number {
    return this.projectiles.size;
  }

  destroyProjectile(projectile: PresentedProjectile): void {
    if (this.projectiles.get(projectile.id) === projectile) {
      this.projectiles.delete(projectile.id);
    }
    if (projectile.trail?.active) {
      projectile.trail.destroy();
    }
    if (projectile.rect.active) {
      projectile.rect.destroy();
    }
  }

  destroyProjectiles(owner?: CombatPresentationOwner): void {
    for (const projectile of [...this.projectiles.values()]) {
      if (!owner || projectile.owner === owner) {
        this.destroyProjectile(projectile);
      }
    }
    for (const blade of [...this.swordBlades.values()]) {
      if (!owner || blade.owner === owner) {
        this.destroySwordBlade(blade);
      }
    }
  }

  private spawnSwordBlade(event: CombatPresentationEvent): void {
    const bladeId = `${event.owner}:blade:${event.id}`;
    const existing = this.swordBlades.get(bladeId);
    if (existing) {
      this.destroySwordBlade(existing);
    }

    const scene = this.host.scene;
    const anchorX = event.effectX + (event.downward ? 0 : event.facing * 6);
    const anchorY = event.effectY + (event.downward ? 4 : -4);
    const container = scene.add.container(anchorX, anchorY);
    container.setDepth(event.owner === 'remote' ? 31 : 30);
    container.setAlpha(0.96);

    const startRotation = event.downward
      ? (event.facing > 0 ? -0.35 : 0.35)
      : (event.facing > 0 ? -0.62 : 0.62);
    const endRotation = event.downward
      ? (event.facing > 0 ? 0.32 : -0.32)
      : (event.facing > 0 ? 0.42 : -0.42);
    container.setRotation(startRotation);

    if (event.downward) {
      this.populateDownwardSwordBlade(container, event.facing);
    } else {
      this.populateSideSwordBlade(container, event.facing);
    }

    const blade: PresentedSwordBlade = {
      id: bladeId,
      owner: event.owner,
      container,
    };
    this.swordBlades.set(blade.id, blade);

    scene.tweens.add({
      targets: container,
      alpha: 0,
      rotation: endRotation,
      scaleX: event.downward ? 0.92 : 1.16,
      scaleY: event.downward ? 1.16 : 0.94,
      duration: Phaser.Math.Clamp(event.durationMs, 115, 240),
      ease: 'Cubic.easeOut',
      onComplete: () => this.destroySwordBlade(blade),
    });
  }

  private populateSideSwordBlade(
    container: Phaser.GameObjects.Container,
    facing: -1 | 1,
  ): void {
    const scene = this.host.scene;
    const direction = facing;

    // Swept crescent smear behind the crisp inner arc edge.
    if (typeof scene.add.graphics === 'function') {
      const arc = scene.add.graphics();
      const center = direction > 0 ? 0 : Math.PI;
      const anticlockwise = direction < 0;
      const drawSweep = (radius: number, spanScale: number, width: number, color: number, alpha: number) => {
        const a0 = center + (direction > 0 ? -1.05 : 1.05) * spanScale;
        const a1 = center + (direction > 0 ? 0.95 : -0.95) * spanScale;
        arc.lineStyle(width, color, alpha);
        arc.beginPath();
        arc.arc(direction * 4, 0, radius, a0, a1, anticlockwise);
        arc.strokePath();
      };
      drawSweep(26, 1, 11, 0x9deaff, 0.24);
      drawSweep(29, 0.9, 5, 0x9fffe5, 0.88);
      drawSweep(31, 0.78, 2, 0xffffff, 0.95);
      container.add(arc);
    }

    const blade = scene.add.rectangle(direction * 2, 0, 30, 4, 0x9fffe5, 0.94);
    blade.setOrigin(direction > 0 ? 0 : 1, 0.5);
    const core = scene.add.rectangle(direction * 4, -0.5, 22, 2, 0xffffff, 0.9);
    core.setOrigin(direction > 0 ? 0 : 1, 0.5);
    const hilt = scene.add.rectangle(-direction * 2, 2, 5, 11, 0x1aa88f, 1);
    hilt.setRotation(direction * 0.45);
    container.add([blade, core, hilt]);
  }

  private populateDownwardSwordBlade(
    container: Phaser.GameObjects.Container,
    facing: -1 | 1,
  ): void {
    const scene = this.host.scene;

    if (typeof scene.add.graphics === 'function') {
      const arc = scene.add.graphics();
      const startAngle = Math.PI * 0.5 - 0.95;
      const endAngle = Math.PI * 0.5 + 0.95;
      arc.lineStyle(11, 0x9deaff, 0.24);
      arc.beginPath();
      arc.arc(0, 6, 26, startAngle, endAngle, false);
      arc.strokePath();
      arc.lineStyle(5, 0x9fffe5, 0.88);
      arc.beginPath();
      arc.arc(0, 6, 29, startAngle + 0.1, endAngle - 0.1, false);
      arc.strokePath();
      arc.lineStyle(2, 0xffffff, 0.95);
      arc.beginPath();
      arc.arc(0, 6, 31, startAngle + 0.22, endAngle - 0.22, false);
      arc.strokePath();
      container.add(arc);
    }

    const blade = scene.add.rectangle(0, 2, 4, 32, 0x9fffe5, 0.94);
    blade.setOrigin(0.5, 0);
    const core = scene.add.rectangle(facing > 0 ? -0.5 : 0.5, 5, 2, 24, 0xffffff, 0.9);
    core.setOrigin(0.5, 0);
    const hilt = scene.add.rectangle(0, -2, 12, 5, 0x1aa88f, 1);
    container.add([blade, core, hilt]);
  }

  private destroySwordBlade(blade: PresentedSwordBlade): void {
    if (this.swordBlades.get(blade.id) === blade) {
      this.swordBlades.delete(blade.id);
    }
    if (blade.container.active) {
      blade.container.destroy(true);
    }
  }

  private spawnProjectile(
    event: CombatPresentationEvent,
    autoUpdate: boolean,
  ): PresentedProjectile {
    const projectileId = `${event.owner}:${event.id}`;
    const existing = this.projectiles.get(projectileId);
    if (existing) {
      this.destroyProjectile(existing);
    }

    const projectilePayload = event.projectile;
    if (!projectilePayload) {
      throw new Error('Cannot spawn a combat projectile without projectile payload.');
    }

    const depth = event.owner === 'remote' ? 28 : 27;
    const dir = projectilePayload.velocityX >= 0 ? 1 : -1;
    const trail = this.host.scene.add.rectangle(
      projectilePayload.x - dir * 10,
      projectilePayload.y,
      14,
      2,
      0x9deaff,
      0.38,
    );
    trail.setDepth(depth - 0.1);

    const rect = this.host.scene.add.rectangle(
      projectilePayload.x,
      projectilePayload.y,
      8,
      3,
      0xffffff,
      1,
    );
    rect.setDepth(depth);

    const createdAt = event.owner === 'local' ? this.host.getLocalTime?.() ?? event.startedAt : event.startedAt;
    const projectile: PresentedProjectile = {
      id: projectileId,
      owner: event.owner,
      rect,
      trail,
      startX: projectilePayload.x,
      startY: projectilePayload.y,
      velocityX: projectilePayload.velocityX,
      createdAt,
      expiresAt: createdAt + projectilePayload.lifetimeMs,
      autoUpdate,
    };
    this.projectiles.set(projectile.id, projectile);
    return projectile;
  }
}
