import Phaser from 'phaser';
import {
  JIMOTHY_ANIMATION_KEYS,
  getJimothyActionAnimationKey,
  type NpcMode,
} from '../../../npcs/model';
import type { RoomSnapshot } from '../../../persistence/roomModel';
import type { LoadedRoomObject } from './model';
import type { LoadedFullRoom } from '../worldStreaming';
import { isAnimationSafelyPlayable } from './animationReadiness';
import { getArcadeBodyBounds, isDynamicArcadeBody, type ArcadeObjectBody } from './bodies';
import { carryPlayerOnMovingPlatform } from './movingPlatforms';
import {
  resolveNpcHorizontalVelocity,
  resolveNpcRoomBoundaryCorrection,
  type NpcRoomBoundaryBounds,
} from './npcEnvironment';
import { syncNpcNameLabelResolution } from './npcNameLabel';
import {
  hasTriangleFloorSupportAtWorldPoint,
  tryStepOntoTriangleLanding,
  type GetRoomOrigin,
} from './triangleFloorSupport';

const NPC_WALK_SPEED = 70;
const NPC_JUMP_VELOCITY = -210;
export const NPC_STEP_JUMP_VELOCITY_X = 52;
const NPC_FOLLOW_STOP_DISTANCE = 7;
const NPC_WANDER_WALK_MIN_MS = 1800;
const NPC_WANDER_WALK_MAX_MS = 4500;
const NPC_WANDER_PAUSE_MIN_MS = 1000;
const NPC_WANDER_PAUSE_MAX_MS = 5000;
const NPC_QUICKSAND_CONTACT_BUFFER_MS = 120;

interface NpcControllerOptions {
  scene: Phaser.Scene;
  getCurrentTime(): number;
  getPlayerBody(): Phaser.Physics.Arcade.Body | null;
  resetDynamicObjectIfOutOfBounds(
    room: RoomSnapshot,
    liveObject: LoadedRoomObject,
    body: Phaser.Physics.Arcade.Body,
  ): boolean;
  getRoomWorldBounds(room: RoomSnapshot): NpcRoomBoundaryBounds;
  applyDirectionalFacing(
    sprite: Phaser.GameObjects.Sprite,
    config: LoadedRoomObject['config'],
    directionX: number,
  ): void;
  hasSolidTerrainAtWorldPoint(room: RoomSnapshot, worldX: number, worldY: number): boolean;
  getRoomOrigin: GetRoomOrigin;
  playBounceFx(
    x: number,
    y: number,
    roomCoordinates: RoomSnapshot['coordinates'],
  ): void;
  bouncePadVelocity: number;
  bouncePadCooldownMs: number;
}

export interface NpcRuntimeStateSnapshot {
  instanceId: string | null;
  name: string;
  alive: boolean;
  victorious: boolean;
  x: number;
  y: number;
}

export class LiveObjectNpcController<TEdgeWall = unknown> {
  private readonly roomBottomedNpcY = new WeakMap<LoadedRoomObject, number>();
  private readonly stepJumpDirectionX = new WeakMap<LoadedRoomObject, -1 | 1>();

  constructor(private readonly options: NpcControllerOptions) {}

  isRestingOnRoomBottom(liveObject: LoadedRoomObject): boolean {
    return this.roomBottomedNpcY.has(liveObject);
  }

  updateNpc(
    rooms: Array<LoadedFullRoom<LoadedRoomObject, TEdgeWall>>,
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
    delta: number,
  ): void {
    const body = liveObject.sprite.body as Phaser.Physics.Arcade.Body | null;
    if (!body) {
      this.syncNameLabel(liveObject);
      return;
    }

    this.carryRidingPlayer(liveObject, body);

    const mode = liveObject.runtime.npcMode ?? 'idle';
    const terrainActor = liveObject.layer === 'terrain';
    const movable = mode !== 'idle' || liveObject.runtime.npcPushable;
    const roomBottomedY = this.roomBottomedNpcY.get(liveObject);
    if (
      roomBottomedY !== undefined &&
      (body.velocity.y < -1 || liveObject.sprite.y < roomBottomedY - 20)
    ) {
      this.roomBottomedNpcY.delete(liveObject);
    }
    const restingOnRoomBottom = this.roomBottomedNpcY.has(liveObject);
    const externallyLaunched =
      this.options.getCurrentTime() < liveObject.runtime.npcBounceCooldownUntil &&
      !body.blocked.down &&
      !body.touching.down;
    const inQuicksand =
      this.options.getCurrentTime() < liveObject.runtime.npcQuicksandUntil;

    body.setAllowGravity(terrainActor && movable && !restingOnRoomBottom);
    body.setImmovable(!movable);
    body.pushable = false;
    body.setDragX(
      movable
        ? liveObject.runtime.specialTileOnIce
          ? 8
          : liveObject.runtime.specialTileOnSticky || inQuicksand
            ? 900
            : 550
        : 0,
    );
    body.setMaxVelocity(
      externallyLaunched || liveObject.runtime.specialTileWindX !== 0 ? 280 : 140,
      externallyLaunched ? 980 : 500,
    );

    if (liveObject.runtime.npcVictorious) {
      body.setVelocityX(0);
      this.playActionAnimation(liveObject, 'victory');
      this.syncNameLabel(liveObject);
      return;
    }

    if (terrainActor && movable) {
      this.options.resetDynamicObjectIfOutOfBounds(loadedRoom.room, liveObject, body);
      this.maybeLaunchFromBouncePad(rooms, loadedRoom, liveObject, body);
    }

    switch (mode) {
      case 'idle':
        this.updateIdle(liveObject, body, delta);
        break;
      case 'wander':
        this.updateWander(loadedRoom.room, liveObject, body, terrainActor, delta);
        break;
      case 'patrol':
        this.updatePatrol(loadedRoom.room, liveObject, body, terrainActor, delta);
        break;
      case 'follow':
        this.updateFollow(loadedRoom.room, liveObject, body, terrainActor, delta);
        break;
    }

    if (movable) {
      this.containNpcInRoom(loadedRoom.room, liveObject, body, mode);
    }
    this.syncNameLabel(liveObject);
  }

  pushFromPlayer(rooms: Iterable<LoadedFullRoom<LoadedRoomObject, TEdgeWall>>): void {
    const playerBody = this.options.getPlayerBody();
    if (!playerBody) return;
    for (const loadedRoom of rooms) {
      if (loadedRoom.runtimeSuspended === true) continue;
      for (const liveObject of loadedRoom.liveObjects) {
        if (liveObject.config.category !== 'npc' || !liveObject.sprite.active) continue;
        const body = liveObject.sprite.body as ArcadeObjectBody | null;
        if (!isDynamicArcadeBody(body) || !body.enable) continue;
        this.applyPlayerPush(liveObject, body, playerBody);
      }
    }
  }

  applyPlayerPush(
    liveObject: LoadedRoomObject,
    npcBody: Phaser.Physics.Arcade.Body,
    playerBody: Phaser.Physics.Arcade.Body,
  ): void {
    const mode = liveObject.runtime.npcMode ?? 'idle';
    const movable = mode !== 'idle' || liveObject.runtime.npcPushable;
    if (!movable) {
      return;
    }

    const verticalOverlap =
      Math.min(npcBody.bottom, playerBody.bottom) -
      Math.max(npcBody.top, playerBody.top);
    if (verticalOverlap < 8 || playerBody.bottom <= npcBody.top + 10) {
      return;
    }

    const npcCenterX = (npcBody.left + npcBody.right) * 0.5;
    const playerCenterX = (playerBody.left + playerBody.right) * 0.5;
    const pushingRight =
      playerCenterX < npcCenterX &&
      playerBody.velocity.x > 20 &&
      playerBody.right > npcBody.left - 4;
    const pushingLeft =
      playerCenterX > npcCenterX &&
      playerBody.velocity.x < -20 &&
      playerBody.left < npcBody.right + 4;
    if (pushingRight && !npcBody.blocked.right && !npcBody.touching.right) {
      npcBody.setVelocityX(Math.max(npcBody.velocity.x, playerBody.velocity.x));
    } else if (pushingLeft && !npcBody.blocked.left && !npcBody.touching.left) {
      npcBody.setVelocityX(Math.min(npcBody.velocity.x, playerBody.velocity.x));
    }
  }

  touchQuicksand(liveObject: LoadedRoomObject): void {
    liveObject.runtime.npcQuicksandUntil = Math.max(
      liveObject.runtime.npcQuicksandUntil,
      this.options.getCurrentTime() + NPC_QUICKSAND_CONTACT_BUFFER_MS,
    );
  }

  setRoomVictory(
    loadedRooms: Iterable<LoadedFullRoom<LoadedRoomObject, TEdgeWall>>,
    roomId: string,
    victorious: boolean,
  ): void {
    for (const loadedRoom of loadedRooms) {
      if (loadedRoom.room.id !== roomId) {
        continue;
      }
      for (const liveObject of loadedRoom.liveObjects) {
        if (liveObject.config.category !== 'npc') {
          continue;
        }
        liveObject.runtime.npcVictorious = victorious;
        if (!victorious) {
          this.options.applyDirectionalFacing(
            liveObject.sprite,
            liveObject.config,
            liveObject.runtime.directionX,
          );
          this.playAnimation(liveObject, JIMOTHY_ANIMATION_KEYS.idle);
        }
      }
    }
  }

  getRoomNpcState(
    loadedRooms: Iterable<LoadedFullRoom<LoadedRoomObject, TEdgeWall>>,
    roomId: string,
    requestedInstanceId: string | null,
  ): NpcRuntimeStateSnapshot | null {
    for (const loadedRoom of loadedRooms) {
      if (loadedRoom.room.id !== roomId) {
        continue;
      }
      const npcs = loadedRoom.liveObjects.filter(
        (candidate) => candidate.config.category === 'npc' && candidate.sprite.active,
      );
      const npc = (
        requestedInstanceId
          ? npcs.find((candidate) => candidate.placedInstanceId === requestedInstanceId)
          : null
      ) ?? npcs[0];
      if (!npc) {
        return null;
      }
      return {
        instanceId: npc.placedInstanceId,
        name: npc.npcName ?? npc.config.name,
        alive: true,
        victorious: npc.runtime.npcVictorious,
        x: npc.sprite.x,
        y: npc.sprite.y,
      };
    }
    return null;
  }

  private updateIdle(
    liveObject: LoadedRoomObject,
    body: Phaser.Physics.Arcade.Body,
    delta: number,
  ): void {
    this.applyHorizontalMovement(liveObject, body, delta, false);
    const playerBody = this.options.getPlayerBody();
    if (playerBody && Math.abs(playerBody.center.x - body.center.x) > 2) {
      liveObject.runtime.directionX = playerBody.center.x >= body.center.x ? 1 : -1;
    }
    this.options.applyDirectionalFacing(
      liveObject.sprite,
      liveObject.config,
      liveObject.runtime.directionX,
    );
    this.playAnimation(liveObject, JIMOTHY_ANIMATION_KEYS.idle);
  }

  private updateWander(
    room: RoomSnapshot,
    liveObject: LoadedRoomObject,
    body: Phaser.Physics.Arcade.Body,
    terrainActor: boolean,
    delta: number,
  ): void {
    const now = this.options.getCurrentTime();
    if (liveObject.runtime.nextActionAt <= 0) {
      liveObject.runtime.npcWalking = true;
      liveObject.runtime.nextActionAt =
        now + Phaser.Math.Between(NPC_WANDER_WALK_MIN_MS, NPC_WANDER_WALK_MAX_MS);
    }

    if (now >= liveObject.runtime.nextActionAt) {
      if (liveObject.runtime.npcWalking) {
        liveObject.runtime.npcWalking = false;
        liveObject.runtime.nextActionAt =
          now + Phaser.Math.Between(NPC_WANDER_PAUSE_MIN_MS, NPC_WANDER_PAUSE_MAX_MS);
      } else {
        liveObject.runtime.npcWalking = true;
        liveObject.runtime.directionX = this.chooseWanderDirection();
        liveObject.runtime.nextActionAt =
          now + Phaser.Math.Between(NPC_WANDER_WALK_MIN_MS, NPC_WANDER_WALK_MAX_MS);
      }
    }

    if (!liveObject.runtime.npcWalking && this.getStepJumpDirection(liveObject, body) === null) {
      this.applyHorizontalMovement(liveObject, body, delta, false);
      this.playAnimation(liveObject, JIMOTHY_ANIMATION_KEYS.idle);
      return;
    }

    if (this.handleBlockedPath(room, liveObject, body, terrainActor, 'wander')) {
      return;
    }
    this.walk(liveObject, body, delta);
  }

  private updatePatrol(
    room: RoomSnapshot,
    liveObject: LoadedRoomObject,
    body: Phaser.Physics.Arcade.Body,
    terrainActor: boolean,
    delta: number,
  ): void {
    this.handleBlockedPath(room, liveObject, body, terrainActor, 'patrol');
    this.walk(liveObject, body, delta);
  }

  private updateFollow(
    room: RoomSnapshot,
    liveObject: LoadedRoomObject,
    body: Phaser.Physics.Arcade.Body,
    terrainActor: boolean,
    delta: number,
  ): void {
    const playerBody = this.options.getPlayerBody();
    if (!playerBody) {
      this.updateIdle(liveObject, body, delta);
      return;
    }

    const deltaX = playerBody.center.x - body.center.x;
    if (Math.abs(deltaX) <= NPC_FOLLOW_STOP_DISTANCE) {
      this.applyHorizontalMovement(liveObject, body, delta, false);
      this.playAnimation(liveObject, JIMOTHY_ANIMATION_KEYS.idle);
      return;
    }

    liveObject.runtime.directionX = deltaX > 0 ? 1 : -1;
    this.handleBlockedPath(room, liveObject, body, terrainActor, 'follow');
    this.walk(liveObject, body, delta);
  }

  private handleBlockedPath(
    room: RoomSnapshot,
    liveObject: LoadedRoomObject,
    body: Phaser.Physics.Arcade.Body,
    terrainActor: boolean,
    mode: NpcMode,
  ): boolean {
    const stepJumpDirectionX = this.getStepJumpDirection(liveObject, body);
    if (stepJumpDirectionX !== null) {
      liveObject.runtime.directionX = stepJumpDirectionX;
      body.setVelocityX(stepJumpDirectionX * NPC_STEP_JUMP_VELOCITY_X);
      return false;
    }

    const directionX = liveObject.runtime.directionX;
    const onTriangleFloor =
      terrainActor
      && Number.isFinite(body.center?.x)
      && hasTriangleFloorSupportAtWorldPoint(
        room,
        body.center.x,
        body.bottom,
        this.options.getRoomOrigin,
      );
    const grounded = body.blocked.down || body.touching.down || onTriangleFloor;
    const blocked =
      directionX < 0
        ? body.blocked.left || body.touching.left
        : body.blocked.right || body.touching.right;
    const canJump = mode === 'follow' || liveObject.runtime.npcCanJumpFall;

    // Same crest transfer as slimes: tile face at a ramp tip is a landing, not a wall.
    if (
      terrainActor
      && blocked
      && Number.isFinite(body.center?.x)
      && tryStepOntoTriangleLanding(room, liveObject, body, true, this.options.getRoomOrigin)
    ) {
      return false;
    }

    if (
      terrainActor &&
      grounded &&
      canJump &&
      blocked &&
      this.hasOneTileJumpSpace(room, body, directionX)
    ) {
      const jumpDirectionX: -1 | 1 = directionX < 0 ? -1 : 1;
      this.stepJumpDirectionX.set(liveObject, jumpDirectionX);
      liveObject.runtime.directionX = jumpDirectionX;
      body.setVelocity(jumpDirectionX * NPC_STEP_JUMP_VELOCITY_X, NPC_JUMP_VELOCITY);
      return false;
    }

    if (!blocked) {
      return false;
    }

    if (mode === 'follow') {
      body.setVelocityX(0);
      this.playAnimation(liveObject, JIMOTHY_ANIMATION_KEYS.idle);
      return true;
    }

    liveObject.runtime.directionX *= -1;
    if (mode === 'wander') {
      liveObject.runtime.npcWalking = false;
      liveObject.runtime.nextActionAt =
        this.options.getCurrentTime() +
        Phaser.Math.Between(NPC_WANDER_PAUSE_MIN_MS, NPC_WANDER_PAUSE_MAX_MS);
      body.setVelocityX(0);
      this.options.applyDirectionalFacing(
        liveObject.sprite,
        liveObject.config,
        liveObject.runtime.directionX,
      );
      this.playAnimation(liveObject, JIMOTHY_ANIMATION_KEYS.idle);
      return true;
    }
    return false;
  }

  private chooseWanderDirection(): -1 | 1 {
    return Phaser.Math.Between(0, 1) === 0 ? -1 : 1;
  }

  private hasOneTileJumpSpace(
    room: RoomSnapshot,
    body: Phaser.Physics.Arcade.Body,
    directionX: number,
  ): boolean {
    const frontX = directionX > 0 ? body.right + 2 : body.left - 2;
    const obstacleY = body.bottom - 8;
    const oneTileUpY = obstacleY - 16;
    const twoTilesUpY = obstacleY - 32;
    return (
      this.options.hasSolidTerrainAtWorldPoint(room, frontX, obstacleY) &&
      !this.options.hasSolidTerrainAtWorldPoint(room, frontX, oneTileUpY) &&
      !this.options.hasSolidTerrainAtWorldPoint(room, frontX, twoTilesUpY)
    );
  }

  private walk(
    liveObject: LoadedRoomObject,
    body: Phaser.Physics.Arcade.Body,
    delta: number,
  ): void {
    this.applyHorizontalMovement(liveObject, body, delta, true);
    this.options.applyDirectionalFacing(
      liveObject.sprite,
      liveObject.config,
      liveObject.runtime.directionX,
    );
    this.playAnimation(liveObject, JIMOTHY_ANIMATION_KEYS.walk);
  }

  private applyHorizontalMovement(
    liveObject: LoadedRoomObject,
    body: Phaser.Physics.Arcade.Body,
    delta: number,
    walking: boolean,
  ): void {
    const externallyLaunched =
      this.options.getCurrentTime() < liveObject.runtime.npcBounceCooldownUntil &&
      !body.blocked.down &&
      !body.touching.down;
    const stepJumpDirectionX = this.stepJumpDirectionX.get(liveObject);
    if (stepJumpDirectionX !== undefined) {
      liveObject.runtime.directionX = stepJumpDirectionX;
    }
    body.setVelocityX(resolveNpcHorizontalVelocity({
      currentVelocityX: body.velocity.x,
      directionX: liveObject.runtime.directionX,
      baseSpeed: stepJumpDirectionX !== undefined ? NPC_STEP_JUMP_VELOCITY_X : NPC_WALK_SPEED,
      deltaMs: delta,
      walking,
      externallyLaunched,
      onIce: liveObject.runtime.specialTileOnIce,
      onSticky: liveObject.runtime.specialTileOnSticky,
      inQuicksand:
        this.options.getCurrentTime() < liveObject.runtime.npcQuicksandUntil,
      windX: liveObject.runtime.specialTileWindX,
    }));
  }

  private containNpcInRoom(
    room: RoomSnapshot,
    liveObject: LoadedRoomObject,
    body: Phaser.Physics.Arcade.Body,
    mode: NpcMode,
  ): boolean {
    const correction = resolveNpcRoomBoundaryCorrection({
      roomBounds: this.options.getRoomWorldBounds(room),
      bodyBounds: {
        left: body.left,
        right: body.right,
        top: body.top,
        bottom: body.bottom,
      },
      velocityX: body.velocity.x,
      velocityY: body.velocity.y,
    });
    if (!correction) {
      return false;
    }

    const nextX = liveObject.sprite.x + correction.deltaX;
    const nextY = liveObject.sprite.y + correction.deltaY;
    const nextVelocityX =
      correction.hitLeft || correction.hitRight ? 0 : body.velocity.x;
    const nextVelocityY =
      correction.hitTop || correction.hitBottom ? 0 : body.velocity.y;
    body.reset(nextX, nextY);
    liveObject.sprite.setPosition(nextX, nextY);
    if (correction.hitBottom) {
      this.roomBottomedNpcY.set(liveObject, nextY);
      body.setAllowGravity(false);
    }
    body.setVelocity(nextVelocityX, nextVelocityY);

    if (mode === 'wander' || mode === 'patrol') {
      if (correction.hitLeft) {
        liveObject.runtime.directionX = 1;
      } else if (correction.hitRight) {
        liveObject.runtime.directionX = -1;
      }
    }
    return true;
  }

  private maybeLaunchFromBouncePad(
    rooms: Array<LoadedFullRoom<LoadedRoomObject, TEdgeWall>>,
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
    body: Phaser.Physics.Arcade.Body,
  ): void {
    const now = this.options.getCurrentTime();
    if (now < liveObject.runtime.npcBounceCooldownUntil || body.velocity.y < -20) {
      return;
    }
    const npcBounds = getArcadeBodyBounds(body);
    for (const room of rooms) {
      for (const candidate of room.liveObjects) {
        if (
          candidate.config.id !== 'bounce_pad' ||
          !candidate.sprite.active ||
          !candidate.sprite.body
        ) {
          continue;
        }
        const padBounds = getArcadeBodyBounds(
          candidate.sprite.body as Phaser.Physics.Arcade.Body | Phaser.Physics.Arcade.StaticBody,
        );
        const horizontalOverlap =
          npcBounds.right > padBounds.left + 2 && npcBounds.left < padBounds.right - 2;
        const footDistance = npcBounds.bottom - padBounds.top;
        if (!horizontalOverlap || footDistance < -5 || footDistance > 9) {
          continue;
        }
        body.setVelocityY(this.options.bouncePadVelocity);
        liveObject.runtime.npcBounceCooldownUntil = now + this.options.bouncePadCooldownMs;
        this.options.playBounceFx(
          liveObject.sprite.x,
          liveObject.sprite.y,
          loadedRoom.room.coordinates,
        );
        return;
      }
    }
  }

  private carryRidingPlayer(
    liveObject: LoadedRoomObject,
    body: Phaser.Physics.Arcade.Body,
  ): void {
    const deltaX = liveObject.sprite.x - liveObject.runtime.previousX;
    const deltaY = liveObject.sprite.y - liveObject.runtime.previousY;
    if (!liveObject.runtime.npcFriendlyFire) {
      carryPlayerOnMovingPlatform(this.options.getPlayerBody(), body, deltaX, deltaY);
    }
    liveObject.runtime.previousX = liveObject.sprite.x;
    liveObject.runtime.previousY = liveObject.sprite.y;
  }

  private getStepJumpDirection(
    liveObject: LoadedRoomObject,
    body: Phaser.Physics.Arcade.Body,
  ): -1 | 1 | null {
    const directionX = this.stepJumpDirectionX.get(liveObject);
    if (directionX === undefined) {
      return null;
    }

    const grounded = body.blocked.down || body.touching.down;
    const velocityY = body.velocity?.y ?? 0;
    if (grounded && velocityY >= -1) {
      this.stepJumpDirectionX.delete(liveObject);
      return null;
    }

    return directionX;
  }

  private playActionAnimation(liveObject: LoadedRoomObject, action: 'victory'): void {
    liveObject.sprite.setFlipX(false);
    this.playAnimation(
      liveObject,
      getJimothyActionAnimationKey(action, liveObject.runtime.directionX),
    );
  }

  private playAnimation(liveObject: LoadedRoomObject, key: string): void {
    if (
      isAnimationSafelyPlayable(this.options.scene.anims, key) &&
      liveObject.sprite.anims.currentAnim?.key !== key
    ) {
      liveObject.sprite.play(key);
    }
  }

  syncNameLabel(liveObject: LoadedRoomObject): void {
    const label = liveObject.npcNameLabel;
    if (!label) {
      return;
    }
    syncNpcNameLabelResolution(label, this.options.scene.cameras.main.zoom);
    label
      .setPosition(liveObject.sprite.x, liveObject.sprite.y - 19)
      .setDepth(liveObject.sprite.depth + 0.05)
      .setVisible(liveObject.sprite.visible && liveObject.sprite.active);
  }
}
