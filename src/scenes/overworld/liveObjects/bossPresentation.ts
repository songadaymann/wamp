import { gameplayNow } from '../gameplayClock';
import type Phaser from 'phaser';
import { bossPhase } from '../../../enemies/boss';
import { prefersReducedMotion } from '../../../ui/reducedMotion';
import type { LoadedRoomObject } from './model';
import type { ArcadeObjectBody } from './bodies';

const paintedHealth = new WeakMap<LoadedRoomObject, number>();
const BOSS_HEALTH_BAR_HEIGHT = 6;
const BOSS_HEALTH_BAR_GAP = 8;
// Minimum transparent padding across each boss's animation sheets. Preview
// crops can cut through the head, so they are not a health-bar anchor.
const BOSS_SPRITE_TOP_PADDING: Record<string, number> = {
  swordsman_ai: 3,
  police_patrolman: 24,
  policewoman: 30,
};

export function createBossPresentation(scene: Phaser.Scene, liveObject: LoadedRoomObject): void {
  if (!liveObject.runtime.boss) return;
  liveObject.bossHealthBar = scene.add.graphics().setDepth(liveObject.sprite.depth + 0.1);
  liveObject.helpers.push(liveObject.bossHealthBar);
  syncBossPresentation(liveObject, gameplayNow(scene));
}

export function syncBossPresentation(liveObject: LoadedRoomObject, now: number): void {
  const boss = liveObject.runtime.boss;
  const bar = liveObject.bossHealthBar;
  if (!boss || !bar?.active) return;
  const body = liveObject.sprite.body as ArcadeObjectBody | null;
  const spriteTop = liveObject.sprite.y - liveObject.sprite.displayHeight * liveObject.sprite.originY
    + (BOSS_SPRITE_TOP_PADDING[liveObject.config.id] ?? 0) * liveObject.sprite.scaleY;
  bar.setPosition(
    Math.round((body ? body.center.x : liveObject.sprite.x) - 15),
    Math.round(Math.min(body?.top ?? Infinity, spriteTop) - BOSS_HEALTH_BAR_HEIGHT - BOSS_HEALTH_BAR_GAP),
  );
  bar.setVisible(liveObject.sprite.visible && boss.health > 0);
  const phase = bossPhase(boss);
  if (paintedHealth.get(liveObject) !== boss.health) {
    bar.clear();
    bar.fillStyle(0x101522, 1).fillRect(0, 0, 30, BOSS_HEALTH_BAR_HEIGHT);
    bar.fillStyle(0x405269, 1).fillRect(1, 1, 28, 4);
    bar.fillStyle(phase === 2 ? 0xffad42 : 0x78e0a1, 1)
      .fillRect(1, 1, Math.ceil(28 * boss.health / boss.maximum), 4);
    paintedHealth.set(liveObject, boss.health);
  }
  if (now < boss.protectedUntil) {
    if (Math.floor(now / 90) % 2 === 0) {
      liveObject.sprite.setTint(0xffddaa);
    } else {
      liveObject.sprite.clearTint();
    }
  } else if (phase === 2 && !prefersReducedMotion() && Math.floor(now / 260) % 2 === 0) {
    liveObject.sprite.setTint(0xffc999);
  } else {
    liveObject.sprite.clearTint();
  }
}

/** An accepted hit interrupts the attack immediately; the AI preserves this recoil during hurt. */
export function applyBossHitRecoil(
  liveObject: LoadedRoomObject,
  playerBody: Phaser.Physics.Arcade.Body | null,
  now: number,
): void {
  const boss = liveObject.runtime.boss;
  if (!boss) return;
  liveObject.runtime.aiState = 'cooldown';
  liveObject.runtime.actionStartedAt = now;
  liveObject.runtime.activatedUntil = now;
  liveObject.runtime.cooldownUntil = boss.hurtUntil;
  const body = liveObject.sprite.body as Phaser.Physics.Arcade.Body | null;
  if (!body) return;
  const away = playerBody
    ? body.center.x >= playerBody.center.x ? 1 : -1
    : -liveObject.runtime.directionX;
  body.setAllowGravity(true);
  body.setVelocity(away * 100, Math.min(body.velocity.y, -120));
}
