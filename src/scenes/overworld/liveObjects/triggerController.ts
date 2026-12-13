import Phaser from 'phaser';
import { coopPlateActorTouches, type CoopPlateActor } from '../../../placedObjects/coopPressurePlates';
import {
  FLUID_SENSOR_OBJECT_ID,
  getBlockSwitchRuntimeTextureKey,
  getObjectById,
  getObjectDefaultFrame,
  isBlockSwitchObjectId,
  isSwitchBlockInitiallyActive,
  isSwitchBlockObjectId,
} from '../../../config';
import type { RoomCoordinates } from '../../../persistence/roomModel';
import type { SfxCue } from '../../../audio/sfx';
import type {
  CreateLiveObjectEntryOptions,
  LiveObjectExplicitRemovalReason,
  LoadedRoomObject,
} from './model';
import type { LoadedFullRoom } from '../worldStreaming';
import {
  arcadeBodiesTouchOrOverlap,
  getArcadeBodyBounds,
} from './bodies';
import type { ArcadeObjectBody } from './bodies';
import { buildLiveObjectKeyIndex } from './indexing';
import {
  buildPressurePlateScanIndex,
  canActorTriggerBlockSwitchByContact,
  canActivatePressurePlate,
  getPressurePressActorBounds,
  getLinkedTargetKey,
  getPressurePlateBounds,
  isFluidSensorTriggeredAt,
  isPressureControlledObject,
} from './triggers';

const BLOCK_SWITCH_COOLDOWN_MS = 320;

interface PressureTargetState {
  active: boolean;
  latched: boolean;
}

interface LiveObjectTriggerControllerOptions<TEdgeWall> {
  getLoadedFullRooms: () => Iterable<LoadedFullRoom<LoadedRoomObject, TEdgeWall>>;
  getPlayerBody: () => Phaser.Physics.Arcade.Body | null;
  getCoopPlateActors?: () => readonly CoopPlateActor[];
  getCurrentTime: () => number;
  getRoomOrigin: (coordinates: RoomCoordinates) => { x: number; y: number };
  playRoomSfx: (cue: SfxCue, roomCoordinates: RoomCoordinates) => void;
  playBounceFx: (
    x: number,
    y: number,
    roomCoordinates: RoomCoordinates,
    cue?: SfxCue | null
  ) => void;
  showTransientStatus: (message: string) => void;
  tryConsumeHeldKey: () => boolean;
  createLiveObjectEntry: (
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    options: CreateLiveObjectEntryOptions,
  ) => LoadedRoomObject | null;
  removeLiveObject: (
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
    reason?: LiveObjectExplicitRemovalReason,
  ) => void;
  onRoomSwitchStateChanged: (event: {
    roomId: string;
    roomCoordinates: RoomCoordinates;
    active: boolean;
  }) => void;
  syncWorldObjectColliders: (
    loadedRooms: Iterable<LoadedFullRoom<LoadedRoomObject, TEdgeWall>>,
  ) => void;
  syncLiveObjectInteractions: (
    loadedRooms: Iterable<LoadedFullRoom<LoadedRoomObject, TEdgeWall>>,
  ) => void;
}

export class LiveObjectTriggerController<TEdgeWall = unknown> {
  private readonly switchStateByRoomId = new Map<string, boolean>();
  private readonly blockSwitchActorLatchesBySwitchKey = new Map<string, Set<string>>();
  private readonly pressureTargetStateByKey = new Map<string, PressureTargetState>();
  private readonly pressureTargetKeyBySourceKey = new Map<string, string>();
  private readonly pressureInitializers: Readonly<Record<string, (liveObject: LoadedRoomObject) => void>> = {
    blast_door: (liveObject) => {
      liveObject.runtime.pressureActive = false;
      this.applyPressureDoorState(liveObject, true);
    },
    barricade: (liveObject) => this.initializeLatchedBuildable(liveObject),
    wooden_bridge: (liveObject) => this.initializeLatchedBuildable(liveObject),
  };
  private readonly pressureHandlers: Readonly<Record<string, (
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
    active: boolean,
    latched: boolean,
  ) => void>> = {
    door_metal: (room, object, active) => this.applyTriggeredDoorState(room, object, active, false),
    trapdoor_metal: (room, object, active) => this.applyTriggeredDoorState(room, object, active, false),
    door_metal_narrow: (room, object, active) => this.applyTriggeredDoorState(room, object, active, false),
    blast_door: (room, object, active) => this.applyTriggeredDoorState(room, object, active, true),
    barricade: (room, object, active, latched) => this.applyTriggeredBuildableState(room, object, active, latched),
    wooden_bridge: (room, object, active, latched) => this.applyTriggeredBuildableState(room, object, active, latched),
    door_locked: (room, object, active, latched) => {
      if (active || latched) this.triggerLinkedLockedDoor(room, object);
    },
    trapdoor_locked: (room, object, active, latched) => {
      if (active || latched) this.triggerLinkedLockedDoor(room, object);
    },
    door_locked_narrow: (room, object, active, latched) => {
      if (active || latched) this.triggerLinkedLockedDoor(room, object);
    },
    cage: (room, object, active, latched) => {
      if (active || latched) this.openTriggeredCage(room, object);
    },
    treasure_chest: (room, object, active, latched) => {
      if (active || latched) this.openTriggeredChest(room, object);
    },
  };

  constructor(private readonly options: LiveObjectTriggerControllerOptions<TEdgeWall>) {}

  resetSwitchStates(): void {
    this.switchStateByRoomId.clear();
    this.blockSwitchActorLatchesBySwitchKey.clear();
    this.pressureTargetStateByKey.clear();
    this.pressureTargetKeyBySourceKey.clear();
    for (const loadedRoom of this.options.getLoadedFullRooms()) {
      this.applySwitchBlockStates(loadedRoom);
    }
  }

  resetSwitchStateForRoom(roomId: string): void {
    this.switchStateByRoomId.delete(roomId);
    for (const targetKey of [...this.pressureTargetStateByKey.keys()]) {
      if (targetKey.startsWith(`${roomId}:`)) {
        this.pressureTargetStateByKey.delete(targetKey);
      }
    }
    for (const sourceKey of [...this.pressureTargetKeyBySourceKey.keys()]) {
      if (sourceKey.startsWith(`${roomId}:`)) {
        this.pressureTargetKeyBySourceKey.delete(sourceKey);
      }
    }
    for (const loadedRoom of this.options.getLoadedFullRooms()) {
      if (loadedRoom.room.id === roomId) {
        this.clearBlockSwitchActorLatchesForRoom(loadedRoom);
        this.applySwitchBlockStates(loadedRoom);
      }
    }
  }

  clearBlockSwitchActorLatchesForRoom(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>
  ): void {
    const roomObjectKeys = new Set(loadedRoom.liveObjects.map((liveObject) => liveObject.key));
    for (const liveObject of loadedRoom.liveObjects) {
      this.blockSwitchActorLatchesBySwitchKey.delete(liveObject.key);
    }
    for (const [switchKey, actorKeys] of this.blockSwitchActorLatchesBySwitchKey) {
      for (const actorKey of roomObjectKeys) {
        actorKeys.delete(actorKey);
      }
      if (actorKeys.size === 0) {
        this.blockSwitchActorLatchesBySwitchKey.delete(switchKey);
      }
    }
  }

  clearPressureTriggerStatesForRoom(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>
  ): void {
    for (const liveObject of loadedRoom.liveObjects) {
      if (
        liveObject.config.id !== 'floor_trigger' &&
        liveObject.config.id !== FLUID_SENSOR_OBJECT_ID
      ) {
        continue;
      }

      const sourceKey = this.getPressureSourceKey(loadedRoom, liveObject);
      const targetKey =
        this.pressureTargetKeyBySourceKey.get(sourceKey) ??
        (liveObject.linkedTargetInstanceId
          ? getLinkedTargetKey(
              liveObject.linkedTargetRoomId ?? loadedRoom.room.id,
              liveObject.linkedTargetInstanceId
            )
          : null);
      if (!targetKey) {
        continue;
      }

      this.releasePressureTargetState(targetKey, !targetKey.startsWith(`${loadedRoom.room.id}:`));
      this.pressureTargetKeyBySourceKey.delete(sourceKey);
    }
  }

  initializePressureControlledObjectState(liveObject: LoadedRoomObject): void {
    this.pressureInitializers[liveObject.config.id]?.(liveObject);
  }

  updatePressurePlates(
    loadedRooms: LoadedFullRoom<LoadedRoomObject, TEdgeWall>[]
  ): void {
    const pressureIndex = buildPressurePlateScanIndex(loadedRooms);
    if (pressureIndex.triggers.length === 0 && pressureIndex.controlledObjects.length === 0) {
      return;
    }

    const loadedControlledTargetKeys = new Set<string>();
    for (const { loadedRoom, liveObject } of pressureIndex.controlledObjects) {
      if (liveObject.placedInstanceId) {
        loadedControlledTargetKeys.add(
          getLinkedTargetKey(loadedRoom.room.id, liveObject.placedInstanceId)
        );
      }
    }

    const linkedTargetKeys = new Set<string>();
    const activeTargetKeys = new Set<string>();
    const coopActors = pressureIndex.triggers.some(({ liveObject }) => liveObject.coopPlate)
      ? this.options.getCoopPlateActors?.() ?? [] : [];

    for (const { loadedRoom, liveObject } of pressureIndex.triggers) {
      if (
        (liveObject.config.id !== 'floor_trigger' && liveObject.config.id !== FLUID_SENSOR_OBJECT_ID) ||
        !liveObject.sprite.active
      ) {
        continue;
      }

      const sourceKey = this.getPressureSourceKey(loadedRoom, liveObject);
      const targetKey = liveObject.linkedTargetInstanceId
        ? getLinkedTargetKey(
            liveObject.linkedTargetRoomId ?? loadedRoom.room.id,
            liveObject.linkedTargetInstanceId
          )
        : null;
      const previousTargetKey = this.pressureTargetKeyBySourceKey.get(sourceKey) ?? null;
      if (previousTargetKey && previousTargetKey !== targetKey) {
        this.releasePressureTargetState(previousTargetKey, true);
      }
      if (targetKey) {
        this.pressureTargetKeyBySourceKey.set(sourceKey, targetKey);
      } else {
        this.pressureTargetKeyBySourceKey.delete(sourceKey);
      }

      const wasPressed = liveObject.runtime.pressureActive;
      const pressed =
        liveObject.config.id === FLUID_SENSOR_OBJECT_ID
          ? isFluidSensorTriggeredAt(loadedRoom.room.id, liveObject.sprite.x, liveObject.sprite.y)
          : (() => {
              const coopBounds = liveObject.coopPlate === true ? getPressurePlateBounds(liveObject) : null;
              return (
                this.isPressurePlatePressed(liveObject, pressureIndex.pressCandidates) ||
                (coopBounds !== null &&
                  coopActors.some((actor) => coopPlateActorTouches(actor, loadedRoom.room.id, coopBounds)))
              );
            })();
      liveObject.runtime.pressureActive = pressed;
      if (liveObject.config.frameCount > 1) {
        liveObject.sprite.setFrame(pressed ? 1 : 0);
      }
      if (pressed && !wasPressed) {
        this.options.playRoomSfx('pressure-plate-down', loadedRoom.room.coordinates);
      }
      if (pressed && targetKey) {
        linkedTargetKeys.add(targetKey);
        activeTargetKeys.add(targetKey);
      } else if (targetKey) {
        linkedTargetKeys.add(targetKey);
      }
    }

    for (const targetKey of linkedTargetKeys) {
      const previous = this.pressureTargetStateByKey.get(targetKey) ?? {
        active: false,
        latched: false,
      };
      const active = activeTargetKeys.has(targetKey);
      const latched =
        previous.latched || (active && !loadedControlledTargetKeys.has(targetKey));

      if (active || latched) {
        this.pressureTargetStateByKey.set(targetKey, { active, latched });
      } else {
        this.pressureTargetStateByKey.delete(targetKey);
      }
    }

    for (const { loadedRoom, liveObject } of pressureIndex.controlledObjects) {
      if (!liveObject.sprite.active || !isPressureControlledObject(liveObject)) {
        continue;
      }

      const placedInstanceId = liveObject.placedInstanceId;
      const targetKey = placedInstanceId
        ? getLinkedTargetKey(loadedRoom.room.id, placedInstanceId)
        : null;
      const targetState = targetKey ? this.pressureTargetStateByKey.get(targetKey) : null;
      const active = targetState?.active ?? false;
      const latched = targetState?.latched ?? false;

      this.applyPressureControlledObjectState(loadedRoom, liveObject, active, latched);
    }
  }

  private applyPressureControlledObjectState(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
    active: boolean,
    latched: boolean,
  ): void {
    this.pressureHandlers[liveObject.config.id]?.(loadedRoom, liveObject, active, latched);
  }

  private initializeLatchedBuildable(liveObject: LoadedRoomObject): void {
    liveObject.runtime.pressureActive = false;
    liveObject.runtime.triggerLatched = false;
    this.applyBarricadeUnbuiltState(liveObject);
  }

  private applyTriggeredDoorState(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
    active: boolean,
    invert: boolean,
  ): void {
    if (liveObject.runtime.pressureActive === active) return;
    liveObject.runtime.pressureActive = active;
    this.applyPressureDoorState(liveObject, invert ? !active : active);
    if (active) this.options.playRoomSfx('door-open', loadedRoom.room.coordinates);
  }

  private applyTriggeredBuildableState(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
    active: boolean,
    latched: boolean,
  ): void {
    if ((!active && !latched) || liveObject.runtime.triggerLatched) return;
    liveObject.runtime.triggerLatched = true;
    this.applyBarricadeBuiltState(liveObject);
    this.options.playRoomSfx('door-open', loadedRoom.room.coordinates);
  }

  private getPressureSourceKey(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
  ): string {
    return getLinkedTargetKey(loadedRoom.room.id, liveObject.placedInstanceId ?? liveObject.key);
  }

  private releasePressureTargetState(targetKey: string, preserveLatched: boolean): void {
    const previous = this.pressureTargetStateByKey.get(targetKey);
    if (!previous) {
      return;
    }

    if (preserveLatched && previous.latched) {
      this.pressureTargetStateByKey.set(targetKey, {
        active: false,
        latched: true,
      });
      return;
    }

    this.pressureTargetStateByKey.delete(targetKey);
  }

  updateBlockSwitchObject(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject
  ): void {
    if (!this.isPlayerTouchingBlockSwitchUnderside(liveObject)) {
      liveObject.runtime.triggerLatched = false;
    }

    this.releaseSeparatedBlockSwitchActorLatches(loadedRoom, liveObject);
    this.checkBlockSwitchActorContacts(loadedRoom, liveObject);
  }

  triggerBlockSwitch(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    switchObject: LoadedRoomObject
  ): void {
    const now = this.options.getCurrentTime();
    if (now < switchObject.runtime.cooldownUntil) {
      return;
    }

    if (!loadedRoom.liveObjects.some((liveObject) => isSwitchBlockObjectId(liveObject.config.id) && liveObject.rhythmBeatDivision == null)) {
      switchObject.runtime.cooldownUntil = now + BLOCK_SWITCH_COOLDOWN_MS;
      this.options.showTransientStatus('No switch blocks in this room.');
      return;
    }

    const nextState = !this.getRoomSwitchState(loadedRoom.room.id);
    this.setRoomSwitchState(loadedRoom.room.id, nextState);
    switchObject.runtime.cooldownUntil = now + BLOCK_SWITCH_COOLDOWN_MS;
    this.applySwitchBlockStates(loadedRoom);
    this.options.onRoomSwitchStateChanged({
      roomId: loadedRoom.room.id,
      roomCoordinates: loadedRoom.room.coordinates,
      active: nextState,
    });
    this.options.playBounceFx(
      switchObject.sprite.x,
      switchObject.sprite.y - 4,
      loadedRoom.room.coordinates,
      'switch-block-toggle'
    );
    this.options.showTransientStatus(nextState ? 'Red blocks active.' : 'Blue blocks active.');
  }

  handleBlockSwitchActorHit(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    switchObject: LoadedRoomObject,
    actor: LoadedRoomObject
  ): void {
    if (
      !isBlockSwitchObjectId(switchObject.config.id) ||
      !switchObject.sprite.active ||
      !actor.sprite.active ||
      !canActorTriggerBlockSwitchByContact(actor)
    ) {
      return;
    }

    const switchBody = switchObject.sprite.body as ArcadeObjectBody | null;
    const actorBody = actor.sprite.body as ArcadeObjectBody | null;
    if (!switchBody || !switchBody.enable || !actorBody || !actorBody.enable) {
      return;
    }

    if (this.isBlockSwitchActorLatched(switchObject, actor)) {
      return;
    }

    this.triggerBlockSwitch(loadedRoom, switchObject);
    this.latchBlockSwitchActor(switchObject, actor);
  }

  maybeTriggerBlockSwitch(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
  ): void {
    if (!isBlockSwitchObjectId(liveObject.config.id) || !liveObject.sprite.active) {
      return;
    }
    if (!this.isPlayerHittingBlockSwitchFromBelow(liveObject)) {
      return;
    }
    if (liveObject.runtime.triggerLatched) {
      return;
    }

    const playerBody = this.options.getPlayerBody();
    if (playerBody && playerBody.velocity.y < -40) {
      playerBody.setVelocityY(-40);
    }
    liveObject.runtime.triggerLatched = true;
    this.triggerBlockSwitch(loadedRoom, liveObject);
  }

  handleLockedDoorContact(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
  ): void {
    if (this.options.tryConsumeHeldKey()) {
      this.options.playBounceFx(
        liveObject.sprite.x,
        liveObject.sprite.y - 6,
        loadedRoom.room.coordinates,
        'door-open'
      );
      this.options.showTransientStatus('Unlocked the door.');
      this.options.removeLiveObject(loadedRoom, liveObject, 'object-removed');
      return;
    }

    if (this.options.getCurrentTime() >= liveObject.runtime.cooldownUntil) {
      liveObject.runtime.cooldownUntil = this.options.getCurrentTime() + 900;
      this.options.showTransientStatus('Need a key.');
    }
  }

  applySwitchBlockStates(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>
  ): void {
    const roomSwitchActive = this.getRoomSwitchState(loadedRoom.room.id);

    for (const liveObject of loadedRoom.liveObjects) {
      if (isBlockSwitchObjectId(liveObject.config.id)) {
        this.setBlockSwitchFace(liveObject, roomSwitchActive);
        continue;
      }

      if (!isSwitchBlockObjectId(liveObject.config.id) || liveObject.rhythmBeatDivision != null) {
        continue;
      }

      const enabled = isSwitchBlockInitiallyActive(liveObject.config.id)
        ? !roomSwitchActive
        : roomSwitchActive;
      this.setSwitchBlockEnabled(liveObject, enabled);
    }
  }

  setRoomSwitchState(roomId: string, active: boolean): void {
    this.switchStateByRoomId.set(roomId, active);
  }

  private checkBlockSwitchActorContacts(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    switchObject: LoadedRoomObject
  ): void {
    if (!isBlockSwitchObjectId(switchObject.config.id) || !switchObject.sprite.active) {
      return;
    }

    const switchBody = switchObject.sprite.body as ArcadeObjectBody | null;
    if (!switchBody || !switchBody.enable) {
      return;
    }

    for (const actor of loadedRoom.liveObjects) {
      if (
        actor === switchObject ||
        !actor.sprite.active ||
        !canActorTriggerBlockSwitchByContact(actor)
      ) {
        continue;
      }

      const actorBody = actor.sprite.body as ArcadeObjectBody | null;
      if (!actorBody || !actorBody.enable || !arcadeBodiesTouchOrOverlap(switchBody, actorBody)) {
        continue;
      }

      this.handleBlockSwitchActorHit(loadedRoom, switchObject, actor);
    }
  }

  private getRoomSwitchState(roomId: string): boolean {
    return this.switchStateByRoomId.get(roomId) ?? false;
  }

  private setBlockSwitchFace(liveObject: LoadedRoomObject, redActive: boolean): void {
    const textureKey = getBlockSwitchRuntimeTextureKey(redActive);
    if (textureKey === liveObject.config.id) {
      liveObject.sprite.setTexture(textureKey, getObjectDefaultFrame(liveObject.config));
    } else {
      liveObject.sprite.setTexture(textureKey);
    }
  }

  private setSwitchBlockEnabled(liveObject: LoadedRoomObject, enabled: boolean): void {
    liveObject.sprite.setTexture(liveObject.config.id, getObjectDefaultFrame(liveObject.config));

    const body = liveObject.sprite.body as ArcadeObjectBody | null;
    if (body) {
      body.enable = enabled;
      if (enabled && 'updateFromGameObject' in body) {
        body.updateFromGameObject();
      }
    }

    liveObject.sprite.setAlpha(enabled ? 1 : 0.16);
  }

  private latchBlockSwitchActor(switchObject: LoadedRoomObject, actor: LoadedRoomObject): void {
    const actorKeys =
      this.blockSwitchActorLatchesBySwitchKey.get(switchObject.key) ?? new Set<string>();
    actorKeys.add(actor.key);
    this.blockSwitchActorLatchesBySwitchKey.set(switchObject.key, actorKeys);
  }

  private isBlockSwitchActorLatched(
    switchObject: LoadedRoomObject,
    actor: LoadedRoomObject
  ): boolean {
    return this.blockSwitchActorLatchesBySwitchKey.get(switchObject.key)?.has(actor.key) ?? false;
  }

  private releaseSeparatedBlockSwitchActorLatches(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    switchObject: LoadedRoomObject
  ): void {
    const actorKeys = this.blockSwitchActorLatchesBySwitchKey.get(switchObject.key);
    if (!actorKeys) {
      return;
    }

    const switchBody = switchObject.sprite.body as ArcadeObjectBody | null;
    if (!switchObject.sprite.active || !switchBody) {
      this.blockSwitchActorLatchesBySwitchKey.delete(switchObject.key);
      return;
    }

    const liveObjectByKey = buildLiveObjectKeyIndex(loadedRoom.liveObjects);
    for (const actorKey of [...actorKeys]) {
      const actor = liveObjectByKey.get(actorKey) ?? null;
      const actorBody = actor?.sprite.body as ArcadeObjectBody | null;
      if (
        !actor ||
        !actor.sprite.active ||
        !actorBody ||
        !arcadeBodiesTouchOrOverlap(switchBody, actorBody)
      ) {
        actorKeys.delete(actorKey);
      }
    }

    if (actorKeys.size === 0) {
      this.blockSwitchActorLatchesBySwitchKey.delete(switchObject.key);
    }
  }

  private isPressurePlatePressed(
    trigger: LoadedRoomObject,
    pressCandidates: LoadedRoomObject[]
  ): boolean {
    const triggerBounds = getPressurePlateBounds(trigger);
    const playerBody = this.options.getPlayerBody();
    if (playerBody && Phaser.Geom.Intersects.RectangleToRectangle(triggerBounds, getArcadeBodyBounds(playerBody))) {
      return true;
    }

    for (const liveObject of pressCandidates) {
      if (
        liveObject === trigger ||
        !liveObject.sprite.active ||
        !canActivatePressurePlate(liveObject) ||
        (!liveObject.sprite.body && liveObject.config.id !== 'rolling_ball')
      ) {
        continue;
      }

      if (
        Phaser.Geom.Intersects.RectangleToRectangle(
          triggerBounds,
          getPressurePressActorBounds(liveObject)
        )
      ) {
        return true;
      }
    }

    return false;
  }

  private applyPressureDoorState(liveObject: LoadedRoomObject, open: boolean): void {
    const body = liveObject.sprite.body as ArcadeObjectBody | null;
    if (body) {
      body.enable = !open;
      if (!open && 'updateFromGameObject' in body) {
        body.updateFromGameObject();
      }
    }

    liveObject.sprite.setAlpha(open ? 0.28 : 1);
    liveObject.sprite.setTint(open ? 0x8ea0ba : 0xb8c4d8);
  }

  private triggerLinkedLockedDoor(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject
  ): void {
    if (liveObject.runtime.triggerLatched) {
      return;
    }

    liveObject.runtime.triggerLatched = true;
    this.options.playBounceFx(
      liveObject.sprite.x,
      liveObject.sprite.y - 6,
      loadedRoom.room.coordinates,
      'door-open'
    );
    this.options.removeLiveObject(loadedRoom, liveObject, 'object-removed');
  }

  private applyBarricadeBuiltState(liveObject: LoadedRoomObject): void {
    const body = liveObject.sprite.body as ArcadeObjectBody | null;
    if (body) {
      body.enable = true;
      if ('updateFromGameObject' in body) {
        body.updateFromGameObject();
      }
    }

    liveObject.sprite.setAlpha(1);
    liveObject.sprite.clearTint();
  }

  private applyBarricadeUnbuiltState(liveObject: LoadedRoomObject): void {
    const body = liveObject.sprite.body as ArcadeObjectBody | null;
    if (body) {
      body.enable = false;
    }

    liveObject.sprite.setAlpha(0.28);
    liveObject.sprite.setTint(0x8ea0ba);
  }

  private openTriggeredCage(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject
  ): void {
    if (liveObject.runtime.triggerLatched) {
      return;
    }

    liveObject.runtime.triggerLatched = true;
    this.options.playRoomSfx('cage-open', loadedRoom.room.coordinates);
    if (liveObject.config.frameCount > 0) {
      liveObject.sprite.setFrame(Math.max(0, liveObject.config.frameCount - 1));
    }
    this.setLiveObjectBodyEnabled(liveObject, false);
    if (liveObject.containedObjectId && getObjectById(liveObject.containedObjectId)?.category === 'enemy') {
      this.spawnTriggeredObject(loadedRoom, liveObject.containedObjectId, {
        x: liveObject.sprite.x - this.options.getRoomOrigin(loadedRoom.room.coordinates).x,
        y: liveObject.sprite.y + 2 - this.options.getRoomOrigin(loadedRoom.room.coordinates).y,
        facing: 'right',
        countsTowardGoals: true,
      });
    }
    this.options.syncWorldObjectColliders(this.options.getLoadedFullRooms());
  }

  private openTriggeredChest(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject
  ): void {
    if (liveObject.runtime.triggerLatched) {
      return;
    }

    liveObject.runtime.triggerLatched = true;
    this.options.playRoomSfx('treasure-open', loadedRoom.room.coordinates);
    if (liveObject.config.frameCount > 0) {
      liveObject.sprite.setFrame(Math.max(0, liveObject.config.frameCount - 1));
    }
    if (
      liveObject.containedObjectId &&
      getObjectById(liveObject.containedObjectId)?.category === 'collectible'
    ) {
      const roomOrigin = this.options.getRoomOrigin(loadedRoom.room.coordinates);
      this.spawnTriggeredObject(loadedRoom, liveObject.containedObjectId, {
        x: liveObject.sprite.x - roomOrigin.x,
        y: liveObject.sprite.y - roomOrigin.y - 12,
        countsTowardGoals: true,
      });
    }
  }

  private setLiveObjectBodyEnabled(liveObject: LoadedRoomObject, enabled: boolean): void {
    const body = liveObject.sprite.body as ArcadeObjectBody | null;
    if (!body) {
      return;
    }

    body.enable = enabled;
    if (enabled && 'updateFromGameObject' in body) {
      body.updateFromGameObject();
    }
  }

  private spawnTriggeredObject(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    objectId: string,
    options: {
      x: number;
      y: number;
      facing?: 'left' | 'right';
      countsTowardGoals: boolean;
    }
  ): void {
    const config = getObjectById(objectId);
    if (!config) {
      return;
    }

    const liveObject = this.options.createLiveObjectEntry(loadedRoom, {
      key: `trigger:${objectId}:${this.options.getCurrentTime()}:${Math.round(options.x)}:${Math.round(options.y)}`,
      config,
      x: options.x,
      y: options.y,
      facing: options.facing,
      layer: 'terrain',
      baseTimeSeed: options.x + options.y,
      placedInstanceId: null,
      linkedTargetRoomId: null,
      linkedTargetInstanceId: null,
      linkedTargetInstanceIds: [],
      containedObjectId: null,
      signText: null,
      objectiveMode: null,
      defeatMode: null,
      countsTowardGoals: options.countsTowardGoals,
    });
    if (!liveObject) {
      return;
    }

    loadedRoom.liveObjects.push(liveObject);
    this.options.syncWorldObjectColliders(this.options.getLoadedFullRooms());
    this.options.syncLiveObjectInteractions([loadedRoom]);
  }

  private isPlayerHittingBlockSwitchFromBelow(liveObject: LoadedRoomObject): boolean {
    const playerBody = this.options.getPlayerBody();
    if (!playerBody) {
      return false;
    }

    const upwardDelta =
      typeof playerBody.deltaY === 'function'
        ? playerBody.deltaY()
        : playerBody.y - (playerBody.prev?.y ?? playerBody.y);
    const separatedUp =
      Boolean(playerBody.blocked?.up) ||
      Boolean(playerBody.touching?.up);
    return (
      (upwardDelta < -0.5 || playerBody.velocity.y < -20 || separatedUp) &&
      this.isPlayerTouchingBlockSwitchUnderside(liveObject)
    );
  }

  private isPlayerTouchingBlockSwitchUnderside(liveObject: LoadedRoomObject): boolean {
    const playerBody = this.options.getPlayerBody();
    const blockBody = liveObject.sprite.body as ArcadeObjectBody | null;
    if (!playerBody || !blockBody) {
      return false;
    }

    const horizontallyOverlapping =
      playerBody.right > blockBody.left + 1 &&
      playerBody.left < blockBody.right - 1;
    return (
      horizontallyOverlapping &&
      playerBody.center.y >= blockBody.center.y - 2 &&
      playerBody.top <= blockBody.bottom + 4
    );
  }
}
