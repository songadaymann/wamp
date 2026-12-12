import { gameplayNow } from '../gameplayClock';
import Phaser from 'phaser';
import { playHaptic } from '../../../feedback/haptics';
import { getObjectDisplayOffset } from '../../../config';
import type { RoomCoordinates } from '../../../persistence/roomModel';
import type { SfxCue } from '../../../audio/sfx';
import {
  SWORDSMAN_AI_OBJECT_ID,
} from '../../../enemies/swordsmanAi';
import type {
  SwordsmanDefeatMode,
  SwordsmanObjectiveMode,
} from '../../../enemies/swordsmanObjectives';
import { getJimothyActionAnimationKey } from '../../../npcs/model';
import type {
  CreateLiveObjectEntryOptions,
  LiveObjectRemovedEvent,
  LoadedRoomObject,
  WeaponHitResult,
} from './model';
import type { LoadedFullRoom } from '../worldStreaming';
import { isAnimationSafelyPlayable } from './animationReadiness';
import { bossPhase, damageBoss } from '../../../enemies/boss';
import { getPoliceAnimationKey, isPoliceEnemyObjectId } from '../../../enemies/policeEnemy';
import { SWORDSMAN_AI_ANIMATION_KEYS } from '../../../enemies/swordsmanAi';
import { applyBossHitRecoil, syncBossPresentation } from './bossPresentation';
import {
  getArcadeBodyBounds,
} from './bodies';
import type { ArcadeObjectBody } from './bodies';

const SWORDSMAN_AI_RESPAWN_DELAY_MS = 1500;

interface EnemyLifecycleSettings {
  enemyStompBounceVelocity: number;
}

interface EnemyLifecycleOptions<TEdgeWall> {
  scene: Phaser.Scene;
  settings: EnemyLifecycleSettings;
  getLoadedFullRooms: () => Iterable<LoadedFullRoom<LoadedRoomObject, TEdgeWall>>;
  getRoomOrigin: (coordinates: RoomCoordinates) => { x: number; y: number };
  getPlayer: () => Phaser.GameObjects.GameObject | null;
  getPlayerBody: () => Phaser.Physics.Arcade.Body | null;
  getEnemyStompBounceVelocity?: () => number;
  playEnemyStompImpact?: () => void;
  addScore: (delta: number) => void;
  playEnemyKillFx: (x: number, y: number, roomCoordinates: RoomCoordinates) => void;
  playBossHitFx?: (x: number, y: number, roomCoordinates: RoomCoordinates) => void;
  playBossPhase2Fx?: (x: number, y: number, roomCoordinates: RoomCoordinates) => void;
  playBossDefeatFx?: (x: number, y: number, roomCoordinates: RoomCoordinates) => void;
  onRollingBallCrush?: (x: number, y: number, roomCoordinates: RoomCoordinates) => void;
  playBounceFx: (
    x: number,
    y: number,
    roomCoordinates: RoomCoordinates,
    cue?: SfxCue | null
  ) => void;
  showTransientStatus: (message: string) => void;
  handlePlayerDeath: (reason: string) => void;
  onEnemyDefeated: (event: {
    roomId: string;
    roomCoordinates: RoomCoordinates;
    enemyName: string;
    instanceId: string | null;
    x: number;
    y: number;
  }) => boolean;
  onNpcDefeated: (event: {
    roomId: string;
    roomCoordinates: RoomCoordinates;
    npcName: string;
    instanceId: string | null;
    x: number;
    y: number;
  }) => void;
  onLiveObjectRemoved: (event: LiveObjectRemovedEvent) => void;
  getSwordsmanObjectiveMode: (liveObject: LoadedRoomObject) => SwordsmanObjectiveMode;
  getSwordsmanDefeatMode: (liveObject: LoadedRoomObject) => SwordsmanDefeatMode;
  swordsmanSwordCanDamagePlayer: (
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
    playerBody: Phaser.Physics.Arcade.Body,
  ) => boolean;
  createLiveObjectEntry: (
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    options: CreateLiveObjectEntryOptions,
  ) => LoadedRoomObject | null;
  destroyLiveObjectInteractions: (liveObject: LoadedRoomObject) => void;
  destroyLiveObjectWorldColliders: (liveObject: LoadedRoomObject) => void;
  destroyLiveObjectHelpers: (liveObject: LoadedRoomObject) => void;
  syncWorldObjectColliders: (
    loadedRooms: Iterable<LoadedFullRoom<LoadedRoomObject, TEdgeWall>>,
  ) => void;
  syncLiveObjectInteractions: (
    loadedRooms: Iterable<LoadedFullRoom<LoadedRoomObject, TEdgeWall>>,
  ) => void;
}

export class LiveObjectEnemyLifecycleController<TEdgeWall = unknown> {
  constructor(private readonly options: EnemyLifecycleOptions<TEdgeWall>) {}

  attackEnemiesInRect(
    loadedRooms: Iterable<LoadedFullRoom<LoadedRoomObject, TEdgeWall>>,
    attackRect: Phaser.Geom.Rectangle,
    maxHits = Number.POSITIVE_INFINITY,
    hitKeys?: Set<string>,
  ): WeaponHitResult[] {
    const hits: WeaponHitResult[] = [];
    if (maxHits <= 0) return hits;

    for (const loadedRoom of loadedRooms) {
      for (const liveObject of [...loadedRoom.liveObjects]) {
        const hitKey = `${loadedRoom.room.id}:${liveObject.key}`;
        if (
          hitKeys?.has(hitKey) ||
          (liveObject.config.category !== 'enemy' && liveObject.config.category !== 'npc') ||
          (liveObject.config.category === 'npc' && !liveObject.runtime.npcFriendlyFire) ||
          !liveObject.sprite.active ||
          !liveObject.sprite.body
        ) {
          continue;
        }

        const enemyBounds = getArcadeBodyBounds(liveObject.sprite.body as ArcadeObjectBody);
        if (!Phaser.Geom.Intersects.RectangleToRectangle(attackRect, enemyBounds)) {
          continue;
        }

        hitKeys?.add(hitKey);
        const hit = this.defeatEnemy(loadedRoom, liveObject);
        if (!hit) {
          continue;
        }

        hits.push(hit);
        if (hits.length >= maxHits) {
          return hits;
        }
      }
    }

    return hits;
  }

  attackEnemyAtPoint(
    loadedRooms: Iterable<LoadedFullRoom<LoadedRoomObject, TEdgeWall>>,
    x: number,
    y: number,
    radius = 6
  ): WeaponHitResult | null {
    const attackRect = new Phaser.Geom.Rectangle(x - radius, y - radius, radius * 2, radius * 2);
    return this.attackEnemiesInRect(loadedRooms, attackRect, 1)[0] ?? null;
  }

  handleEnemyContact(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject
  ): void {
    const playerBody = this.options.getPlayerBody();
    const player = this.options.getPlayer();
    if (!playerBody || !player || !liveObject.sprite.body) {
      return;
    }

    const enemyBody = liveObject.sprite.body as ArcadeObjectBody;
    const stomped = playerBody.velocity.y > 40 && playerBody.bottom <= enemyBody.top + 10;

    if (liveObject.config.id === SWORDSMAN_AI_OBJECT_ID) {
      if (stomped) {
        playerBody.setVelocityY(this.getStompBounceVelocity());
        if (this.defeatEnemy(loadedRoom, liveObject)) this.playStompImpact();
        if (this.options.getSwordsmanDefeatMode(liveObject) === 'invincible') {
          this.options.playBounceFx(liveObject.sprite.x, liveObject.sprite.y, loadedRoom.room.coordinates);
        }
      } else if (
        this.options.getSwordsmanObjectiveMode(liveObject) === 'duel' &&
        this.options.swordsmanSwordCanDamagePlayer(loadedRoom, liveObject, playerBody)
      ) {
        this.options.handlePlayerDeath(`${liveObject.config.name} cut you down.`);
      }
      return;
    }

    if (!stomped) {
      this.options.handlePlayerDeath(`${liveObject.config.name} hit you.`);
      return;
    }

    playerBody.setVelocityY(this.getStompBounceVelocity());
    if (this.defeatEnemy(loadedRoom, liveObject)) this.playStompImpact();
  }

  handleNpcContact(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
  ): void {
    const playerBody = this.options.getPlayerBody();
    if (!playerBody || !liveObject.sprite.body) {
      return;
    }

    const npcBody = liveObject.sprite.body as ArcadeObjectBody;
    const stomped = playerBody.velocity.y > 40 && playerBody.bottom <= npcBody.top + 10;
    if (!stomped || !liveObject.runtime.npcFriendlyFire) {
      return;
    }

    playerBody.setVelocityY(this.getStompBounceVelocity());
    const defeated = this.defeatEnemy(loadedRoom, liveObject);
    if (defeated) this.playStompImpact();
    if (!defeated && liveObject.runtime.npcDefeatMode === 'invincible') {
      this.options.playBounceFx(
        liveObject.sprite.x,
        liveObject.sprite.y,
        loadedRoom.room.coordinates,
      );
    }
  }

  defeatNpc(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
  ): WeaponHitResult | null {
    if (liveObject.config.category !== 'npc') {
      return null;
    }
    return this.defeatEnemy(loadedRoom, liveObject);
  }

  defeatFromRollingBall(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
  ): WeaponHitResult | null {
    if (liveObject.config.category !== 'enemy' && liveObject.config.category !== 'npc') {
      return null;
    }
    const result = this.defeatEnemy(loadedRoom, liveObject);
    if (result) {
      this.options.onRollingBallCrush?.(result.x, result.y, loadedRoom.room.coordinates);
    }
    return result;
  }

  private playStompImpact(): void {
    playHaptic('hit');
    this.options.playEnemyStompImpact?.();
  }

  private getStompBounceVelocity(): number {
    return this.options.getEnemyStompBounceVelocity?.() ?? this.options.settings.enemyStompBounceVelocity;
  }

  private defeatEnemy(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject
  ): WeaponHitResult | null {
    if (!liveObject.sprite.active) {
      return null;
    }
    const isNpc = liveObject.config.category === 'npc';
    const defeatMode = isNpc
      ? liveObject.runtime.npcDefeatMode
      : liveObject.config.id === SWORDSMAN_AI_OBJECT_ID
        ? this.options.getSwordsmanDefeatMode(liveObject)
        : 'defeatable';
    if (defeatMode === 'invincible') {
      if (gameplayNow(this.options.scene) >= liveObject.runtime.cooldownUntil) {
        liveObject.runtime.cooldownUntil = gameplayNow(this.options.scene) + 700;
        this.options.showTransientStatus(`${liveObject.config.name} can't be defeated.`);
      }
      return null;
    }

    const x = liveObject.sprite.x;
    const y = liveObject.sprite.y;
    const enemyName = isNpc ? liveObject.npcName ?? liveObject.config.name : liveObject.config.name;
    const isBoss = Boolean(liveObject.runtime.boss);
    if (liveObject.runtime.boss) {
      const now = gameplayNow(this.options.scene);
      const prevPhase = bossPhase(liveObject.runtime.boss);
      const damage = damageBoss(liveObject.runtime.boss, now);
      if (damage === 'protected') return null;
      if (damage === 'hurt') {
        const nextPhase = bossPhase(liveObject.runtime.boss);
        applyBossHitRecoil(liveObject, this.options.getPlayerBody(), now);
        syncBossPresentation(liveObject, now);
        if (prevPhase === 1 && nextPhase === 2) {
          this.options.playBossPhase2Fx?.(x, y, loadedRoom.room.coordinates);
        } else {
          this.options.playBossHitFx?.(x, y, loadedRoom.room.coordinates);
        }
        return { roomId: loadedRoom.room.id, enemyName, x, y };
      }
    }
    const roomOrigin = this.options.getRoomOrigin(loadedRoom.room.coordinates);
    const respawnOptions =
      (
        (isNpc && defeatMode === 'respawn') ||
        (
          liveObject.config.id === SWORDSMAN_AI_OBJECT_ID &&
          this.options.getSwordsmanDefeatMode(liveObject) === 'respawn'
        )
      )
        ? this.createLiveObjectRespawnOptions(loadedRoom, liveObject)
        : null;

    if (!isNpc) {
      this.options.addScore(10);
    }
    if (isBoss && this.options.playBossDefeatFx) {
      this.options.playBossDefeatFx(x, y, loadedRoom.room.coordinates);
    } else {
      this.options.playEnemyKillFx(x, y, loadedRoom.room.coordinates);
    }
    this.options.onLiveObjectRemoved({
      roomId: loadedRoom.room.id,
      roomCoordinates: loadedRoom.room.coordinates,
      objectKey: liveObject.key,
      objectId: liveObject.config.id,
      instanceId: liveObject.placedInstanceId,
      reason: isNpc ? 'npc-defeated' : 'enemy-defeated',
      x: x - roomOrigin.x,
      y: y - roomOrigin.y,
    });
    this.options.destroyLiveObjectInteractions(liveObject);
    this.options.destroyLiveObjectWorldColliders(liveObject);
    this.options.destroyLiveObjectHelpers(liveObject);
    const body = liveObject.sprite.body as ArcadeObjectBody | null;
    if (body) {
      body.enable = false;
    }
    loadedRoom.liveObjects = loadedRoom.liveObjects.filter((candidate) => candidate !== liveObject);

    const handledStatus = !isNpc && liveObject.countsTowardGoals
      ? this.options.onEnemyDefeated({
          roomId: loadedRoom.room.id,
          roomCoordinates: loadedRoom.room.coordinates,
          enemyName,
          instanceId: liveObject.placedInstanceId,
          x: x - roomOrigin.x,
          y: y - roomOrigin.y,
        })
      : false;
    if (isNpc) {
      this.options.onNpcDefeated({
        roomId: loadedRoom.room.id,
        roomCoordinates: loadedRoom.room.coordinates,
        npcName: enemyName,
        instanceId: liveObject.placedInstanceId,
        x: x - roomOrigin.x,
        y: y - roomOrigin.y,
      });
    }
    if (!handledStatus) {
      this.options.showTransientStatus(
        respawnOptions ? `${enemyName} will respawn.` : `${enemyName} defeated.`
      );
    }

    if (respawnOptions) {
      this.scheduleLiveObjectRespawn(loadedRoom, respawnOptions);
    }

    const deathAnimation = isNpc
      ? getJimothyActionAnimationKey('death', liveObject.runtime.directionX)
      : liveObject.runtime.boss
        ? isPoliceEnemyObjectId(liveObject.config.id)
          ? getPoliceAnimationKey(liveObject.config.id, 'death')
          : SWORDSMAN_AI_ANIMATION_KEYS.death
        : null;
    if (deathAnimation && isAnimationSafelyPlayable(this.options.scene.anims, deathAnimation)) {
      liveObject.sprite.clearTint();
      if (isNpc) {
        liveObject.sprite.setFlipX(false);
      }
      liveObject.sprite.play(deathAnimation);
      this.options.scene.time.delayedCall(isNpc ? 350 : 500, () => liveObject.sprite.destroy());
    } else {
      liveObject.sprite.destroy();
    }

    return {
      roomId: loadedRoom.room.id,
      enemyName,
      x,
      y,
    };
  }

  private createLiveObjectRespawnOptions(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
  ): CreateLiveObjectEntryOptions {
    const roomOrigin = this.options.getRoomOrigin(loadedRoom.room.coordinates);
    const displayOffset = getObjectDisplayOffset(liveObject.config);
    const x = liveObject.runtime.baseX - roomOrigin.x - displayOffset.x;
    const y = liveObject.runtime.baseY - roomOrigin.y - displayOffset.y;
    return {
      key: liveObject.key,
      config: liveObject.config,
      x,
      y,
      facing: liveObject.runtime.initialDirectionX >= 0 ? 'right' : 'left',
      layer: liveObject.layer,
      baseTimeSeed: x + y,
      placedInstanceId: liveObject.placedInstanceId,
      linkedTargetRoomId: liveObject.linkedTargetRoomId,
      linkedTargetInstanceId: liveObject.linkedTargetInstanceId,
      linkedTargetInstanceIds: liveObject.linkedTargetInstanceIds,
      containedObjectId: liveObject.containedObjectId,
      signText: liveObject.signText,
      objectiveMode: liveObject.runtime.aiObjectiveMode,
      defeatMode: liveObject.runtime.aiDefeatMode,
      bossHitPoints: liveObject.runtime.boss?.maximum ?? null,
      policeBehaviorMode: liveObject.runtime.policeBehaviorMode,
      policePatrolShoots: liveObject.runtime.policePatrolShoots,
      npcMode: liveObject.runtime.npcMode,
      npcPushable: liveObject.runtime.npcPushable,
      npcCanJumpFall: liveObject.runtime.npcCanJumpFall,
      npcPlayerCollision: liveObject.runtime.npcPlayerCollision,
      npcFriendlyFire: liveObject.runtime.npcFriendlyFire,
      npcName: liveObject.npcName,
      npcDefeatMode: liveObject.runtime.npcDefeatMode,
      countsTowardGoals: liveObject.countsTowardGoals,
    };
  }

  private scheduleLiveObjectRespawn(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    options: CreateLiveObjectEntryOptions,
  ): void {
    this.options.scene.time.delayedCall(SWORDSMAN_AI_RESPAWN_DELAY_MS, () => {
      if (!this.isLoadedRoomStillActive(loadedRoom)) {
        return;
      }
      if (loadedRoom.liveObjects.some((liveObject) => liveObject.key === options.key)) {
        return;
      }

      const respawned = this.options.createLiveObjectEntry(loadedRoom, options);
      if (!respawned) {
        return;
      }

      loadedRoom.liveObjects.push(respawned);
      this.options.syncWorldObjectColliders(this.options.getLoadedFullRooms());
      this.options.syncLiveObjectInteractions([loadedRoom]);
    });
  }

  private isLoadedRoomStillActive(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
  ): boolean {
    for (const candidate of this.options.getLoadedFullRooms()) {
      if (candidate === loadedRoom) {
        return true;
      }
    }
    return false;
  }
}
