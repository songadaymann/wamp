import Phaser from 'phaser';
import {
  decodeTileDataValue,
  FLUID_SENSOR_OBJECT_ID,
  isPhaseFizzlerObjectId,
  isPortalGunObjectId,
  isPushableObjectConfig,
  isRollingBallObjectId,
  isSpecialTileKindGid,
  PHASE_FIZZLER_OBJECT_ID,
  PORTAL_GUN_OBJECT_ID,
  ROOM_HEIGHT,
  ROOM_PX_HEIGHT,
  ROOM_PX_WIDTH,
  ROOM_WIDTH,
  TILE_SIZE,
} from '../../config';
import { playSfx, type SfxCue } from '../../audio/sfx';
import {
  FLUID_ACID,
  FLUID_LAVA,
  FLUID_WATER,
  type NonEmptyFluidType,
} from '../../fluids/model';
import { FluidCanvasRenderer } from '../../fluids/renderer';
import { FluidSimulation } from '../../fluids/sim';
import { cloneRoomSnapshot, type RoomCoordinates, type RoomSnapshot } from '../../persistence/roomModel';
import {
  checkPortalCrossing,
  isTileCarvedByPortals,
  raycastPortalShot,
  updatePortalAnimations,
} from '../../portals/engine';
import {
  createEmptyPortalPair,
  isPortalPairLinked,
  type PortalColor,
  type PortalPairState,
  type PortalTileGrid,
  type PortalVector2,
  type SurfaceCellKind,
} from '../../portals/model';
import { WavyPortalWindowRenderer, type PortalShotBeam } from '../../portals/renderer';
import { buildRoomSnapshotTexture } from '../../visuals/roomSnapshotTexture';
import {
  type TetherVibePortalLight,
  type TetherVibeSpatialSnapshot,
  type TetherVibeSplashEvent,
} from '../../visuals/tetherVibeLoader';
import { getTetherVibeSettings } from '../../visuals/tetherVibeSettings';
import { getRollingBallSimState } from './liveObjects/liveUtilitySession';
import type { LoadedRoomObject } from './liveObjects';
import { setActiveFluidSensorProbe } from './liveObjects/triggers';
import { getGravityVector, type PlayerGravityDirection } from './specialTiles';
import {
  collectLiveFluidObstacles,
  createEmptyFluidObstacles,
  extractStaticTileForceZones,
  type CollectedRoomFluidObstacles,
} from './spatialFluidObstacles';
import { getTerrainTileCollisionProfile } from './terrainCollision';
import type { LoadedFullRoom } from './worldStreaming';

interface FluidSeedTile {
  tx: number;
  ty: number;
  type: NonEmptyFluidType;
}

interface RoomSpatialRuntime {
  roomId: string;
  roomSnapshot: RoomSnapshot;
  originX: number;
  originY: number;
  grid: PortalTileGrid;
  fluidSeeds: FluidSeedTile[];
  staticTileForceZones: ReturnType<typeof extractStaticTileForceZones>;
  liveObstacles: CollectedRoomFluidObstacles;
  hasPortalWalls: boolean;
  hasPortalGun: boolean;
  pair: PortalPairState;
  fluidSim: FluidSimulation;
  fluidRenderer: FluidCanvasRenderer | null;
  portalRenderer: WavyPortalWindowRenderer | null;
  portalWallGlowGraphics: Phaser.GameObjects.Graphics | null;
  roomImage: Phaser.GameObjects.Image;
  playBackdropOverlay: Phaser.GameObjects.Image | null;
  playBackdropTextureKey: string | null;
  beams: PortalShotBeam[];
  pendingSplashes: TetherVibeSplashEvent[];
  lastWaterfallSplashSec: number;
  playModeActive: boolean;
}

export interface OverworldSpatialPortalFluidHost<TEdgeWall> {
  scene: Phaser.Scene;
  getMode: () => 'browse' | 'edit' | 'play' | string;
  getCurrentTime: () => number;
  getPlayerBody: () => Phaser.Physics.Arcade.Body | null;
  getPlayerSprite: () => Phaser.GameObjects.Sprite | null;
  getLoadedFullRooms: () => Iterable<LoadedFullRoom<LoadedRoomObject, TEdgeWall>>;
  getRoomOrigin: (coordinates: RoomCoordinates) => { x: number; y: number };
  teleportPlayerTo: (x: number, y: number, velocity: { x: number; y: number }) => void;
  grantExternalLaunchGrace: (durationMs: number) => void;
  handlePlayerDeath: (reason: string) => void;
  showTransientStatus: (message: string) => void;
  getRoomGravityDirection?: () => PlayerGravityDirection;
  isSpecialTileHidden?: (roomId: string, tileX: number, tileY: number) => boolean;
  playRoomSfx?: (cue: SfxCue, coordinates: RoomCoordinates) => void;
}

const PORTAL_WALL_GLOW_DEPTH = 14;
const DYNAMIC_FLUID_DEPTH = 18;
const WAVY_PORTAL_WINDOW_DEPTH = 28;

function getSpecialFluidTypeForGid(gid: number): NonEmptyFluidType | null {
  if (isSpecialTileKindGid(gid, 'dynamicWater')) return FLUID_WATER;
  if (isSpecialTileKindGid(gid, 'dynamicAcid')) return FLUID_ACID;
  if (isSpecialTileKindGid(gid, 'dynamicLava')) return FLUID_LAVA;
  return null;
}

function roomUsesSpatialPortalsOrFluids(room: RoomSnapshot): boolean {
  for (let ty = 0; ty < ROOM_HEIGHT; ty += 1) {
    const row = room.tileData.terrain[ty];
    if (!row) continue;
    for (let tx = 0; tx < ROOM_WIDTH; tx += 1) {
      const decoded = decodeTileDataValue(row[tx]);
      if (decoded.gid <= 0) continue;
      if (
        isSpecialTileKindGid(decoded.gid, 'portalWall') ||
        isSpecialTileKindGid(decoded.gid, 'mirrorWall') ||
        getSpecialFluidTypeForGid(decoded.gid) !== null
      ) {
        return true;
      }
    }
  }
  return room.placedObjects.some(
    (obj) =>
      obj.id === PORTAL_GUN_OBJECT_ID ||
      obj.id === FLUID_SENSOR_OBJECT_ID ||
      obj.id === PHASE_FIZZLER_OBJECT_ID,
  );
}

function buildRoomPortalTileGrid(
  room: RoomSnapshot,
  isTileHidden?: (tileX: number, tileY: number) => boolean,
): {
  grid: PortalTileGrid;
  fluidSeeds: FluidSeedTile[];
  hasPortalWalls: boolean;
  hasMirrorWalls: boolean;
  hasPortalGun: boolean;
} {
  const cells: SurfaceCellKind[] = new Array(ROOM_WIDTH * ROOM_HEIGHT).fill('empty');
  const fluidSeeds: FluidSeedTile[] = [];
  let hasPortalWalls = false;
  let hasMirrorWalls = false;

  for (let ty = 0; ty < ROOM_HEIGHT; ty += 1) {
    const row = room.tileData.terrain[ty];
    if (!row) continue;
    for (let tx = 0; tx < ROOM_WIDTH; tx += 1) {
      const decoded = decodeTileDataValue(row[tx]);
      if (decoded.gid > 0) {
        if (isSpecialTileKindGid(decoded.gid, 'portalWall')) {
          cells[ty * ROOM_WIDTH + tx] = 'portal_wall';
          hasPortalWalls = true;
          continue;
        }
        if (isSpecialTileKindGid(decoded.gid, 'mirrorWall')) {
          cells[ty * ROOM_WIDTH + tx] = 'mirror';
          hasMirrorWalls = true;
          continue;
        }
        // One-way platforms act as drainage grates (let fluids and portal shots pass cleanly).
        if (isSpecialTileKindGid(decoded.gid, 'oneWayPlatform')) {
          continue;
        }
        const fluidType = getSpecialFluidTypeForGid(decoded.gid);
        if (fluidType !== null) {
          fluidSeeds.push({ tx, ty, type: fluidType });
          continue;
        }
      }
      const profile = getTerrainTileCollisionProfile(room, tx, ty);
      if (profile.hasCollision && !profile.isSmartBackgroundSurface) {
        cells[ty * ROOM_WIDTH + tx] = 'solid';
      }
    }
  }

  let hasPortalGun = false;
  for (const placed of room.placedObjects) {
    if (placed.id === PORTAL_GUN_OBJECT_ID) {
      hasPortalGun = true;
    } else if (placed.id === PHASE_FIZZLER_OBJECT_ID) {
      const cx = Math.floor(placed.x / TILE_SIZE);
      const centerTy = Math.floor(placed.y / TILE_SIZE);
      for (let dy = -1; dy <= 1; dy += 1) {
        const ty = centerTy + dy;
        if (cx >= 0 && cx < ROOM_WIDTH && ty >= 0 && ty < ROOM_HEIGHT) {
          if (cells[ty * ROOM_WIDTH + cx] === 'empty') {
            cells[ty * ROOM_WIDTH + cx] = 'fizzler';
          }
        }
      }
    }
  }

  const grid: PortalTileGrid = {
    width: ROOM_WIDTH,
    height: ROOM_HEIGHT,
    tileSize: TILE_SIZE,
    getCell(tx: number, ty: number): SurfaceCellKind {
      if (tx < 0 || ty < 0 || tx >= ROOM_WIDTH || ty >= ROOM_HEIGHT) return 'solid';
      const cell = cells[ty * ROOM_WIDTH + tx];
      // Broken bricks and crumbled blocks immediately open up to fluids and portal shots!
      if (cell === 'solid' && isTileHidden?.(tx, ty)) {
        return 'empty';
      }
      return cell;
    },
  };

  return { grid, fluidSeeds, hasPortalWalls, hasMirrorWalls, hasPortalGun };
}

/**
 * Integrates Link-Loop-inspired wavy living-window Spatial Portals and 2D SPH metaball
 * fluids (Water, Acid, Lava) directly into WAMP's live OverworldPlayScene.
 */
export class OverworldSpatialPortalFluidController<TEdgeWall = unknown> {
  private readonly rooms = new Map<string, RoomSpatialRuntime>();
  private readonly entityCooldowns = new WeakMap<object, number>();
  private equippedRoomId: string | null = null;
  private tapPortalColor: PortalColor = 'blue';
  private playerPortalCooldownUntil = 0;
  private playerWasInDynamicWater = false;
  private lastStepTimeMs = 0;
  private elapsedSec = 0;
  private pointerWorld = { x: 0, y: 0, active: false };
  private readonly handlePointerDownBound: (pointer: Phaser.Input.Pointer) => void;
  private readonly handlePointerMoveBound: (pointer: Phaser.Input.Pointer) => void;

  constructor(private readonly host: OverworldSpatialPortalFluidHost<TEdgeWall>) {
    this.handlePointerDownBound = (pointer) => this.handlePointerDown(pointer);
    this.handlePointerMoveBound = (pointer) => this.handlePointerMove(pointer);
    this.host.scene.input.on('pointerdown', this.handlePointerDownBound);
    this.host.scene.input.on('pointermove', this.handlePointerMoveBound);
    setActiveFluidSensorProbe((roomId, worldX, worldY) =>
      this.isFluidSensorSubmerged(roomId, worldX, worldY),
    );
  }

  /** Called by SpecialTilesController to carve collision on linked Portal Wall tiles. */
  isPortalWallTileCarved(worldX: number, worldY: number): boolean {
    if (this.host.getMode() !== 'play') return false;
    for (const runtime of this.rooms.values()) {
      if (!isPortalPairLinked(runtime.pair)) continue;
      const lx = worldX - runtime.originX;
      const ly = worldY - runtime.originY;
      if (lx < 0 || ly < 0 || lx >= ROOM_PX_WIDTH || ly >= ROOM_PX_HEIGHT) continue;
      const tx = Math.floor(lx / TILE_SIZE);
      const ty = Math.floor(ly / TILE_SIZE);
      if (isTileCarvedByPortals(runtime.pair, tx, ty)) {
        return true;
      }
    }
    return false;
  }

  /** Called by SpecialTilesController so WAMP's native swimming activates in dynamic Water. */
  isBodyInDynamicWater(body: Phaser.Physics.Arcade.Body): boolean {
    if (this.host.getMode() !== 'play') return false;
    for (const runtime of this.rooms.values()) {
      if (runtime.fluidSim.getActiveParticleCount() === 0) continue;
      const lx = body.x - runtime.originX;
      const ly = body.y - runtime.originY;
      if (lx + body.width < 0 || ly + body.height < 0 || lx > ROOM_PX_WIDTH || ly > ROOM_PX_HEIGHT) {
        continue;
      }
      const sample = runtime.fluidSim.sampleRegion(lx, ly, body.width, body.height);
      if (sample.waterFill > 0.16) {
        return true;
      }
    }
    return false;
  }

  /** Called by LiveObjectTriggerController so Fluid Sensors open linked doors/bridges/cages. */
  isFluidSensorSubmerged(roomId: string, worldX: number, worldY: number): boolean {
    const runtime = this.rooms.get(roomId);
    if (!runtime || runtime.fluidSim.getActiveParticleCount() === 0) return false;
    const lx = worldX - runtime.originX;
    const ly = worldY - runtime.originY;
    const sample = runtime.fluidSim.sampleRegion(lx - 8, ly - 8, 16, 16);
    return sample.totalFill > 0.22;
  }

  /** Supplies live portal lights, dynamic fluid glow centroids, and splash bursts to TetherVibeRuntime. */
  consumeTetherVibeSnapshot(roomId: string): TetherVibeSpatialSnapshot | null {
    const runtime = this.rooms.get(roomId);
    if (!runtime || !runtime.playModeActive) return null;

    const portals: TetherVibePortalLight[] = [];
    if (runtime.pair.blue) {
      portals.push({
        x: runtime.pair.blue.worldX,
        y: runtime.pair.blue.worldY,
        color: 'blue',
        bloom: runtime.pair.blue.bloom,
      });
    }
    if (runtime.pair.orange) {
      portals.push({
        x: runtime.pair.orange.worldX,
        y: runtime.pair.orange.worldY,
        color: 'orange',
        bloom: runtime.pair.orange.bloom,
      });
    }

    const fluidLights = runtime.fluidRenderer ? [...runtime.fluidRenderer.getLightClusters()] : [];
    const splashes = runtime.pendingSplashes.length > 0 ? runtime.pendingSplashes.splice(0) : [];

    if (portals.length === 0 && fluidLights.length === 0 && splashes.length === 0) {
      return null;
    }
    return { portals, fluidLights, splashes };
  }

  private queueSplash(runtime: RoomSpatialRuntime, splash: TetherVibeSplashEvent): void {
    if (runtime.pendingSplashes.length >= 12) return;
    runtime.pendingSplashes.push(splash);
  }

  update(): void {
    const mode = this.host.getMode();
    if (mode !== 'play') {
      if (this.equippedRoomId !== null || this.rooms.size > 0) {
        this.deactivatePlayVisuals();
      }
      this.lastStepTimeMs = 0;
      return;
    }

    const nowMs = this.host.getCurrentTime();
    const dtSec =
      this.lastStepTimeMs > 0
        ? Math.min(1 / 30, Math.max(1 / 240, (nowMs - this.lastStepTimeMs) / 1000))
        : 1 / 60;
    this.lastStepTimeMs = nowMs;
    this.elapsedSec += dtSec;

    const loadedRooms = Array.from(this.host.getLoadedFullRooms());
    const activeRoomIds = new Set<string>();

    for (const loadedRoom of loadedRooms) {
      if (loadedRoom.runtimeSuspended === true) continue;
      if (!roomUsesSpatialPortalsOrFluids(loadedRoom.room)) continue;
      activeRoomIds.add(loadedRoom.room.id);
      const runtime = this.ensureRoomRuntime(loadedRoom);
      this.ensurePlayModeActivated(loadedRoom, runtime);
    }

    // Tear down any runtime whose room is no longer loaded.
    for (const roomId of Array.from(this.rooms.keys())) {
      if (!activeRoomIds.has(roomId)) {
        this.destroyRoomRuntime(roomId);
      }
    }

    if (this.rooms.size === 0) return;

    const playerBody = this.host.getPlayerBody();
    const currentRoom = playerBody ? this.findRoomContainingPoint(loadedRooms, playerBody.center.x, playerBody.center.y) : null;

    // Enforce room-scoped Portal Gun lifecycle: leaving the equipped room clears portals & gun.
    if (this.equippedRoomId && currentRoom && currentRoom.room.id !== this.equippedRoomId) {
      const prevRuntime = this.rooms.get(this.equippedRoomId);
      if (prevRuntime) {
        prevRuntime.pair.blue = null;
        prevRuntime.pair.orange = null;
      }
      this.equippedRoomId = null;
    }

    for (const loadedRoom of loadedRooms) {
      const runtime = this.rooms.get(loadedRoom.room.id);
      if (!runtime) continue;

      this.stepRoomFluidAndObjects(loadedRoom, runtime, dtSec, nowMs);
      this.renderRoomPortalsAndFluids(loadedRoom, runtime, dtSec);
    }
  }

  handleFullRoomDestroyed(roomId: string): void {
    this.destroyRoomRuntime(roomId);
  }

  resetForRoom(loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>): void {
    const runtime = this.rooms.get(loadedRoom.room.id);
    if (!runtime) return;
    runtime.pair.blue = null;
    runtime.pair.orange = null;
    runtime.beams = [];
    runtime.fluidSim.clear();
    if (runtime.fluidSeeds.length > 0) {
      runtime.fluidSim.seedFromFluidTiles(runtime.grid, runtime.fluidSeeds);
    }
    if (this.equippedRoomId === loadedRoom.room.id) {
      this.equippedRoomId = null;
    }
    for (const liveObject of loadedRoom.liveObjects) {
      if (isPortalGunObjectId(liveObject.config.id)) {
        liveObject.sprite.setVisible(true);
        liveObject.sprite.setActive(true);
      }
    }
    this.playerPortalCooldownUntil = 0;
    this.playerWasInDynamicWater = false;
  }

  resetAll(): void {
    this.equippedRoomId = null;
    this.playerPortalCooldownUntil = 0;
    this.playerWasInDynamicWater = false;
    this.lastStepTimeMs = 0;
    for (const loadedRoom of this.host.getLoadedFullRooms()) {
      this.resetForRoom(loadedRoom);
    }
  }

  destroy(): void {
    this.host.scene.input.off('pointerdown', this.handlePointerDownBound);
    this.host.scene.input.off('pointermove', this.handlePointerMoveBound);
    setActiveFluidSensorProbe(null);
    for (const roomId of Array.from(this.rooms.keys())) {
      this.destroyRoomRuntime(roomId);
    }
  }

  private deactivatePlayVisuals(): void {
    this.equippedRoomId = null;
    this.playerPortalCooldownUntil = 0;
    this.playerWasInDynamicWater = false;
    // Tear down active spatial runtimes on leaving Play mode so returning from the Editor
    // always rebuilds fresh from the latest edited tiles, fluids, and objects.
    for (const roomId of Array.from(this.rooms.keys())) {
      this.destroyRoomRuntime(roomId);
    }
  }

  private ensureRoomRuntime(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
  ): RoomSpatialRuntime {
    const existing = this.rooms.get(loadedRoom.room.id);
    if (existing) {
      if (existing.roomSnapshot === loadedRoom.room && existing.roomImage === loadedRoom.image) {
        return existing;
      }
      this.destroyRoomRuntime(loadedRoom.room.id);
    }

    const origin = this.host.getRoomOrigin(loadedRoom.room.coordinates);
    const roomId = loadedRoom.room.id;
    const { grid, fluidSeeds, hasPortalWalls, hasMirrorWalls, hasPortalGun } = buildRoomPortalTileGrid(
      loadedRoom.room,
      (tx, ty) => this.host.isSpecialTileHidden?.(roomId, tx, ty) ?? false,
    );
    const staticTileForceZones = extractStaticTileForceZones(loadedRoom.room);
    const liveObstacles = createEmptyFluidObstacles();
    const fluidSim = new FluidSimulation(ROOM_WIDTH, ROOM_HEIGHT, TILE_SIZE);
    if (fluidSeeds.length > 0) {
      fluidSim.seedFromFluidTiles(grid, fluidSeeds);
    }

    const safeId = loadedRoom.room.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const fluidRenderer =
      fluidSeeds.length > 0
        ? new FluidCanvasRenderer(
            this.host.scene,
            fluidSim,
            DYNAMIC_FLUID_DEPTH,
            `__wamp_fluid_${safeId}`,
            origin.x,
            origin.y,
          )
        : null;

    const portalRenderer =
      hasPortalWalls || hasPortalGun
        ? new WavyPortalWindowRenderer(
            this.host.scene,
            ROOM_PX_WIDTH,
            ROOM_PX_HEIGHT,
            WAVY_PORTAL_WINDOW_DEPTH,
            `__wamp_portals_${safeId}`,
            origin.x,
            origin.y,
          )
        : null;

    let portalWallGlowGraphics: Phaser.GameObjects.Graphics | null = null;
    if (hasPortalWalls || hasMirrorWalls) {
      portalWallGlowGraphics = this.createPortalWallGlowOverlay(grid, origin.x, origin.y);
    }

    let playBackdropOverlay: Phaser.GameObjects.Image | null = null;
    let playBackdropTextureKey: string | null = null;
    if (fluidSeeds.length > 0) {
      // Build a clean play-mode room texture with static fluid seed tiles hidden so the live
      // metaball water/acid/lava renders cleanly over the exact room background.
      const cleanSnapshot = cloneRoomSnapshot(loadedRoom.room);
      for (const seed of fluidSeeds) {
        cleanSnapshot.tileData.terrain[seed.ty][seed.tx] = -1;
      }
      playBackdropTextureKey = `__wamp_fluid_backdrop_${safeId}`;
      buildRoomSnapshotTexture(this.host.scene, cleanSnapshot, playBackdropTextureKey, TILE_SIZE, {
        includeBackground: false,
        includeObjects: false,
        includedLayers: ['background', 'terrain'],
      });
      playBackdropOverlay = this.host.scene.add
        .image(origin.x, origin.y, playBackdropTextureKey)
        .setOrigin(0, 0)
        .setDepth(loadedRoom.image.depth);
      loadedRoom.image.setVisible(false);
    }

    const runtime: RoomSpatialRuntime = {
      roomId: loadedRoom.room.id,
      roomSnapshot: loadedRoom.room,
      originX: origin.x,
      originY: origin.y,
      grid,
      fluidSeeds,
      staticTileForceZones,
      liveObstacles,
      hasPortalWalls,
      hasPortalGun,
      pair: createEmptyPortalPair(),
      fluidSim,
      fluidRenderer,
      portalRenderer,
      portalWallGlowGraphics,
      roomImage: loadedRoom.image,
      playBackdropOverlay,
      playBackdropTextureKey,
      beams: [],
      pendingSplashes: [],
      lastWaterfallSplashSec: 0,
      playModeActive: true,
    };

    this.rooms.set(loadedRoom.room.id, runtime);
    return runtime;
  }

  private ensurePlayModeActivated(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    runtime: RoomSpatialRuntime,
  ): void {
    if (runtime.playModeActive) return;
    runtime.playModeActive = true;
    runtime.fluidSim.clear();
    if (runtime.fluidSeeds.length > 0) {
      runtime.fluidSim.seedFromFluidTiles(runtime.grid, runtime.fluidSeeds);
    }
    runtime.fluidRenderer?.setVisible(true);
    runtime.portalRenderer?.setVisible(true);
    runtime.playBackdropOverlay?.setVisible(true);
    if (runtime.playBackdropOverlay) {
      runtime.roomImage.setVisible(false);
    }
    runtime.portalWallGlowGraphics?.setVisible(true);
    for (const liveObject of loadedRoom.liveObjects) {
      if (isPortalGunObjectId(liveObject.config.id)) {
        liveObject.sprite.setVisible(true);
        liveObject.sprite.setActive(true);
      }
    }
  }

  private createPortalWallGlowOverlay(
    grid: PortalTileGrid,
    originX: number,
    originY: number,
  ): Phaser.GameObjects.Graphics {
    const g = this.host.scene.add.graphics().setDepth(PORTAL_WALL_GLOW_DEPTH);
    for (let ty = 0; ty < ROOM_HEIGHT; ty += 1) {
      for (let tx = 0; tx < ROOM_WIDTH; tx += 1) {
        const cell = grid.getCell(tx, ty);
        if (cell !== 'portal_wall' && cell !== 'mirror') continue;
        const x = originX + tx * TILE_SIZE;
        const y = originY + ty * TILE_SIZE;
        const edges: Array<[number, number, number, number, number, number]> = [
          [0, -1, x, y + 0.5, x + TILE_SIZE, y + 0.5],
          [0, 1, x, y + TILE_SIZE - 0.5, x + TILE_SIZE, y + TILE_SIZE - 0.5],
          [-1, 0, x + 0.5, y, x + 0.5, y + TILE_SIZE],
          [1, 0, x + TILE_SIZE - 0.5, y, x + TILE_SIZE - 0.5, y + TILE_SIZE],
        ];
        for (const [dx, dy, x1, y1, x2, y2] of edges) {
          const neighbor = grid.getCell(tx + dx, ty + dy);
          if (neighbor !== 'empty' && neighbor !== 'fizzler') continue;
          if (cell === 'mirror') {
            g.lineStyle(3, 0xc8e4ff, 0.34);
            g.lineBetween(x1, y1, x2, y2);
            g.lineStyle(1.5, 0xffffff, 0.96);
            g.lineBetween(x1, y1, x2, y2);
          } else {
            g.lineStyle(4, 0x67d8ff, 0.36);
            g.lineBetween(x1, y1, x2, y2);
            g.lineStyle(1.75, 0xf2fbff, 0.95);
            g.lineBetween(x1, y1, x2, y2);
          }
        }
      }
    }
    return g;
  }

  private destroyRoomRuntime(roomId: string): void {
    const runtime = this.rooms.get(roomId);
    if (!runtime) return;
    runtime.fluidRenderer?.destroy();
    runtime.portalRenderer?.destroy();
    runtime.portalWallGlowGraphics?.destroy();
    if (runtime.playBackdropOverlay) {
      if (runtime.roomImage.scene) {
        runtime.roomImage.setVisible(true);
      }
      runtime.playBackdropOverlay.destroy();
    }
    if (
      runtime.playBackdropTextureKey &&
      this.host.scene.textures.exists(runtime.playBackdropTextureKey)
    ) {
      this.host.scene.textures.remove(runtime.playBackdropTextureKey);
    }
    if (this.equippedRoomId === roomId) {
      this.equippedRoomId = null;
    }
    this.rooms.delete(roomId);
  }

  private findRoomContainingPoint(
    loadedRooms: readonly LoadedFullRoom<LoadedRoomObject, TEdgeWall>[],
    worldX: number,
    worldY: number,
  ): LoadedFullRoom<LoadedRoomObject, TEdgeWall> | null {
    for (const loadedRoom of loadedRooms) {
      const origin = this.host.getRoomOrigin(loadedRoom.room.coordinates);
      if (
        worldX >= origin.x &&
        worldY >= origin.y &&
        worldX < origin.x + ROOM_PX_WIDTH &&
        worldY < origin.y + ROOM_PX_HEIGHT
      ) {
        return loadedRoom;
      }
    }
    return null;
  }

  private pointerToWorld(pointer: Phaser.Input.Pointer): { x: number; y: number } {
    const cam = this.host.scene.cameras?.main;
    if (cam) {
      const pt = cam.getWorldPoint(pointer.x, pointer.y);
      return { x: pt.x, y: pt.y };
    }
    return { x: pointer.worldX, y: pointer.worldY };
  }

  private handlePointerMove(pointer: Phaser.Input.Pointer): void {
    if (this.host.getMode() !== 'play' || !this.equippedRoomId) return;
    const world = this.pointerToWorld(pointer);
    this.pointerWorld.x = world.x;
    this.pointerWorld.y = world.y;
    this.pointerWorld.active = true;
  }

  private handlePointerDown(pointer: Phaser.Input.Pointer): void {
    if (this.host.getMode() !== 'play' || !this.equippedRoomId) return;
    const runtime = this.rooms.get(this.equippedRoomId);
    const playerBody = this.host.getPlayerBody();
    if (!runtime || !playerBody) return;

    // Ignore clicks on DOM overlay controls.
    const target = pointer.event?.target as HTMLElement | null;
    if (target && target.tagName !== 'CANVAS') return;

    if (pointer.rightButtonDown()) {
      pointer.event?.preventDefault?.();
    }

    const explicitOrange = pointer.rightButtonDown() || Boolean(pointer.event && 'shiftKey' in pointer.event && pointer.event.shiftKey);
    const color: PortalColor = explicitOrange ? 'orange' : this.tapPortalColor;

    const world = this.pointerToWorld(pointer);
    const originX = playerBody.center.x - runtime.originX;
    const originY = playerBody.center.y - runtime.originY;
    const targetX = world.x - runtime.originX;
    const targetY = world.y - runtime.originY;

    const shot = raycastPortalShot(
      runtime.grid,
      runtime.pair,
      color,
      originX,
      originY,
      targetX,
      targetY,
      undefined,
      runtime.liveObstacles,
    );

    runtime.beams.push({
      color,
      path: shot.path,
      outcome: shot.outcome,
      ageSec: 0,
      durationSec: shot.bounces > 0 ? 0.3 : 0.22,
    });

    if (shot.bounces > 0) {
      playSfx('collect-gem', {
        volumeMultiplier: 0.55,
        playbackRateMultiplier: Math.min(1.85, 1.3 + shot.bounces * 0.12),
      });
      for (let i = 1; i < shot.path.length - 1; i += 1) {
        const bp = shot.path[i];
        this.queueSplash(runtime, {
          x: runtime.originX + bp.x,
          y: runtime.originY + bp.y,
          kind: 'portal',
          intensity: 0.65,
          color: 0xeaf7ff,
        });
      }
    }

    if (shot.outcome === 'placed' && shot.portal) {
      runtime.pair[color] = shot.portal;
      this.tapPortalColor = color === 'blue' ? 'orange' : 'blue';
      this.queueSplash(runtime, {
        x: runtime.originX + shot.portal.worldX,
        y: runtime.originY + shot.portal.worldY,
        kind: 'portal',
        intensity: 1.0,
        color: color === 'blue' ? 0x4ccfff : 0xff9434,
      });
      playSfx('warp');
    } else if (shot.outcome === 'fizzled') {
      this.host.showTransientStatus('Portal shot fizzled on Phase Fizzler!');
    }
  }

  private stepRoomFluidAndObjects(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    runtime: RoomSpatialRuntime,
    dtSec: number,
    nowMs: number,
  ): void {
    const playerBody = this.host.getPlayerBody();

    // 1. Collect live dynamic blockers (closed doors/trapdoors, solid switch/rhythm blocks,
    // brick boxes, moving platforms, cages), triangle ramps, crate displacers & force zones!
    const obstacles = collectLiveFluidObstacles(
      loadedRoom.liveObjects,
      runtime.staticTileForceZones,
      runtime.originX,
      runtime.originY,
      runtime.liveObstacles,
    );
    const gravityDir = this.host.getRoomGravityDirection?.() ?? 'down';
    const gravityVec = getGravityVector(gravityDir);

    // Step 2D SPH particle fluid simulation with live WAMP obstacles & room gravity!
    runtime.fluidSim.step(dtSec, runtime.grid, runtime.pair, {
      gravity: gravityVec,
      solidRects: obstacles.solidRects,
      triangles: obstacles.triangles,
      displacers: obstacles.displacers,
      forceZones: obstacles.forceZones,
    });

    // 2. Player interactions (Portal Gun pickup, Fizzler, Fluid splash/hazards, Portal crossing).
    if (playerBody) {
      const pLocalX = playerBody.x - runtime.originX;
      const pLocalY = playerBody.y - runtime.originY;
      const playerInRoom =
        pLocalX + playerBody.width > 0 &&
        pLocalY + playerBody.height > 0 &&
        pLocalX < ROOM_PX_WIDTH &&
        pLocalY < ROOM_PX_HEIGHT;

      if (playerInRoom) {
        // Equip Portal Gun on touch!
        if (this.equippedRoomId !== runtime.roomId) {
          for (const liveObject of loadedRoom.liveObjects) {
            if (!isPortalGunObjectId(liveObject.config.id) || !liveObject.sprite.active) continue;
            if (
              Math.hypot(
                playerBody.center.x - liveObject.sprite.x,
                playerBody.center.y - liveObject.sprite.y,
              ) < 20
            ) {
              this.equippedRoomId = runtime.roomId;
              liveObject.sprite.setVisible(false);
              liveObject.sprite.setActive(false);
              this.host.scene.input.mouse?.disableContextMenu();
              playSfx('collect-gem');
              this.tapPortalColor = 'blue';
              this.host.showTransientStatus(
                'Portal Gun equipped! Click Portal Walls to place Blue, then Orange (Right-click for Orange).',
              );
              break;
            }
          }
        }

        // Fizzler clears active portals while letting player pass through.
        for (const liveObject of loadedRoom.liveObjects) {
          if (!isPhaseFizzlerObjectId(liveObject.config.id) || !liveObject.sprite.active) continue;
          const b = liveObject.sprite.getBounds();
          if (
            playerBody.right > b.left &&
            playerBody.left < b.right &&
            playerBody.bottom > b.top &&
            playerBody.top < b.bottom
          ) {
            if (runtime.pair.blue || runtime.pair.orange) {
              runtime.pair.blue = null;
              runtime.pair.orange = null;
              this.host.showTransientStatus('Phase Fizzler cleared your active portals.');
            }
          }
        }

        // Dynamic fluid splash + Acid/Lava hazard death!
        if (runtime.fluidSim.getActiveParticleCount() > 0) {
          const sample = runtime.fluidSim.sampleRegion(
            pLocalX,
            pLocalY,
            playerBody.width,
            playerBody.height,
          );
          if (sample.acidFill > 0.18 || sample.lavaFill > 0.18) {
            this.host.handlePlayerDeath(sample.acidFill >= sample.lavaFill ? 'acid' : 'lava');
            return;
          }
          const inWaterNow = sample.waterFill > 0.16;
          if (inWaterNow && (!this.playerWasInDynamicWater || Math.hypot(playerBody.velocity.x, playerBody.velocity.y) > 95)) {
            runtime.fluidSim.applySplashImpulse(
              playerBody.center.x - runtime.originX,
              playerBody.center.y - runtime.originY,
              playerBody.velocity.x,
              playerBody.velocity.y,
              24,
              this.playerWasInDynamicWater ? 0.24 : 0.9,
            );
            this.queueSplash(runtime, {
              x: playerBody.center.x,
              y: playerBody.bottom - 3,
              vx: playerBody.velocity.x,
              vy: playerBody.velocity.y,
              kind: 'water',
              intensity: this.playerWasInDynamicWater ? 0.45 : 1.05,
            });
          }
          this.playerWasInDynamicWater = inWaterNow;
        }

        // Spatial portal crossing with rotated momentum!
        if (nowMs >= this.playerPortalCooldownUntil && isPortalPairLinked(runtime.pair)) {
          const crossing = checkPortalCrossing(
            runtime.pair,
            { x: pLocalX, y: pLocalY, width: playerBody.width, height: playerBody.height },
            { x: playerBody.velocity.x, y: playerBody.velocity.y },
            165,
          );
          if (crossing) {
            this.host.grantExternalLaunchGrace(280);
            this.host.teleportPlayerTo(
              runtime.originX + crossing.x,
              runtime.originY + crossing.y,
              { x: crossing.vx, y: crossing.vy },
            );
            this.queueSplash(runtime, {
              x: runtime.originX + crossing.x,
              y: runtime.originY + crossing.y,
              vx: crossing.vx * 0.25,
              vy: crossing.vy * 0.25,
              kind: 'portal',
              intensity: 1.15,
              color: 0x6ae2ff,
            });
            this.playerPortalCooldownUntil = nowMs + 150;
            playSfx('warp');
          }
        }
      }
    }

    // 3. Live objects: Buoyant Crates, Rolling Balls, Enemies & Projectiles!
    for (const liveObject of loadedRoom.liveObjects) {
      if (!liveObject.sprite.active) continue;
      const cooldownUntil = this.entityCooldowns.get(liveObject) ?? 0;

      // A. Rolling Balls
      if (isRollingBallObjectId(liveObject.config.id)) {
        const ballState = getRollingBallSimState(liveObject);
        if (!ballState) continue;
        const bx = ballState.x - runtime.originX;
        const by = ballState.y - runtime.originY;
        const r = ballState.radius;

        if (runtime.fluidSim.getActiveParticleCount() > 0) {
          const sample = runtime.fluidSim.sampleRegion(bx - r, by - r, r * 2, r * 2);
          if (sample.totalFill > 0.14) {
            ballState.vx += (sample.flowVx - ballState.vx) * Math.min(1, dtSec * 2.5);
            if (Math.hypot(ballState.vx, ballState.vy) > 45) {
              runtime.fluidSim.applySplashImpulse(bx, by, ballState.vx, ballState.vy, 20, 0.35);
            }
          }
        }

        if (nowMs >= cooldownUntil && isPortalPairLinked(runtime.pair)) {
          const crossing = checkPortalCrossing(
            runtime.pair,
            { x: bx - r, y: by - r, width: r * 2, height: r * 2 },
            { x: ballState.vx, y: ballState.vy },
            155,
          );
          if (crossing) {
            ballState.x = runtime.originX + crossing.x;
            ballState.y = runtime.originY + crossing.y;
            ballState.vx = crossing.vx;
            ballState.vy = crossing.vy;
            liveObject.sprite.setPosition(ballState.x, ballState.y);
            this.entityCooldowns.set(liveObject, nowMs + 160);
            playSfx('warp');
          }
        }
        continue;
      }

      const body = liveObject.sprite.body as Phaser.Physics.Arcade.Body | null;
      if (!body || !('velocity' in body)) continue;

      const lx = body.x - runtime.originX;
      const ly = body.y - runtime.originY;

      // B. Buoyant Crates (float opposite active room gravity & ride currents in water!)
      if (isPushableObjectConfig(liveObject.config) && runtime.fluidSim.getActiveParticleCount() > 0) {
        const sample = runtime.fluidSim.sampleRegion(lx, ly, body.width, body.height);
        if (sample.totalFill > 0.12) {
          const liftAccel = Math.min(1150, sample.totalFill * 1450);
          if (gravityVec.y !== 0) {
            body.velocity.y = Math.max(-145, Math.min(145, body.velocity.y - gravityVec.y * liftAccel * dtSec));
            body.velocity.y *= Math.pow(0.25, dtSec);
            body.velocity.x += (sample.flowVx - body.velocity.x) * Math.min(1, dtSec * 3.0);
          } else {
            body.velocity.x = Math.max(-145, Math.min(145, body.velocity.x - gravityVec.x * liftAccel * dtSec));
            body.velocity.x *= Math.pow(0.25, dtSec);
            body.velocity.y += (sample.flowVy - body.velocity.y) * Math.min(1, dtSec * 3.0);
          }
          if (Math.hypot(body.velocity.x, body.velocity.y) > 35) {
            runtime.fluidSim.applySplashImpulse(
              lx + body.width * 0.5,
              ly + body.height * 0.5,
              body.velocity.x,
              body.velocity.y,
              18,
              0.22,
            );
          }
        }
      }

      // C. Enemies dissolved by poured Acid or Lava!
      if (liveObject.config.category === 'enemy' && runtime.fluidSim.getActiveParticleCount() > 0) {
        const sample = runtime.fluidSim.sampleRegion(lx, ly, body.width, body.height);
        if (sample.acidFill > 0.14 || sample.lavaFill > 0.14) {
          liveObject.sprite.setActive(false);
          liveObject.sprite.setVisible(false);
          body.enable = false;
          playSfx('enemy-kill');
          continue;
        }
      }

      // D. Crates, Enemies & Projectiles crossing linked Spatial Portals!
      const canPortal =
        isPushableObjectConfig(liveObject.config) ||
        liveObject.config.category === 'enemy' ||
        liveObject.config.id === 'cannon_bullet' ||
        liveObject.config.id === 'fireball';
      if (canPortal && nowMs >= cooldownUntil && isPortalPairLinked(runtime.pair)) {
        const crossing = checkPortalCrossing(
          runtime.pair,
          { x: lx, y: ly, width: body.width, height: body.height },
          { x: body.velocity.x, y: body.velocity.y },
          140,
        );
        if (crossing) {
          const nextWorldX = runtime.originX + crossing.x;
          const nextWorldY = runtime.originY + crossing.y;
          liveObject.sprite.setPosition(nextWorldX, nextWorldY);
          body.reset(nextWorldX, nextWorldY);
          body.setVelocity(crossing.vx, crossing.vy);
          this.entityCooldowns.set(liveObject, nowMs + 160);
          playSfx('warp');
        }
      }
    }
  }

  private renderRoomPortalsAndFluids(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    runtime: RoomSpatialRuntime,
    dtSec: number,
  ): void {
    // Update shot beams.
    for (let i = runtime.beams.length - 1; i >= 0; i -= 1) {
      runtime.beams[i].ageSec += dtSec;
      if (runtime.beams[i].ageSec >= runtime.beams[i].durationSec) {
        runtime.beams.splice(i, 1);
      }
    }

    const backdropKey = runtime.playBackdropTextureKey ?? loadedRoom.textureKey;
    const backdropCanvas = this.host.scene.textures.exists(backdropKey)
      ? (this.host.scene.textures.get(backdropKey).getSourceImage() as HTMLCanvasElement)
      : null;

    // Render 2D SPH metaball fluid surface clipped cleanly to solid tiles, closed doors & ramps!
    const vibeSettings = getTetherVibeSettings();
    runtime.fluidRenderer?.render(
      this.elapsedSec,
      runtime.grid,
      vibeSettings.enabled
        ? {
            backdropCanvas,
            reflectionStrength: vibeSettings.waterReflections,
            waterlineStrength: vibeSettings.waterlineGlow,
          }
        : null,
      runtime.liveObstacles.solidRects,
      runtime.liveObstacles.triangles,
    );

    // Emit periodic mist + glint spray where falling portal waterfalls slam into pools or floors!
    if (
      vibeSettings.enabled &&
      vibeSettings.ripplesAndSplashes > 0.01 &&
      runtime.fluidRenderer &&
      this.elapsedSec - runtime.lastWaterfallSplashSec > 0.14
    ) {
      const impacts = runtime.fluidRenderer.getWaterfallImpacts();
      if (impacts.length > 0) {
        runtime.lastWaterfallSplashSec = this.elapsedSec;
        const impact = impacts[0];
        this.queueSplash(runtime, {
          x: runtime.originX + impact.x,
          y: runtime.originY + impact.y,
          kind: impact.kind,
          intensity: 0.42,
        });
      }
    }

    if (!runtime.portalRenderer) return;

    const focusPoints: PortalVector2[] = [];
    const playerBody = this.host.getPlayerBody();
    if (playerBody) {
      focusPoints.push({
        x: playerBody.center.x - runtime.originX,
        y: playerBody.center.y - runtime.originY,
      });
    }
    for (const liveObject of loadedRoom.liveObjects) {
      if (!liveObject.sprite.active) continue;
      if (
        isPushableObjectConfig(liveObject.config) ||
        isRollingBallObjectId(liveObject.config.id)
      ) {
        focusPoints.push({
          x: liveObject.sprite.x - runtime.originX,
          y: liveObject.sprite.y - runtime.originY,
        });
      }
    }

    updatePortalAnimations(
      runtime.pair,
      dtSec,
      focusPoints,
      runtime.fluidSim.getPortalTransferActivity(),
    );

    if (!backdropCanvas) return;

    const aimPreview =
      this.equippedRoomId === runtime.roomId && playerBody && this.pointerWorld.active
        ? this.computeAimPreview(runtime, playerBody)
        : null;

    runtime.portalRenderer.render({
      pair: runtime.pair,
      timeSec: this.elapsedSec,
      roomBackdropCanvas: backdropCanvas,
      fluidCanvas: runtime.fluidRenderer?.getCanvas() ?? null,
      drawDynamicEntities: (ctx) => this.drawRoomSpritesIntoPortalWindow(ctx, loadedRoom, runtime),
      beams: runtime.beams,
      aimPreview,
    });
  }

  private computeAimPreview(
    runtime: RoomSpatialRuntime,
    playerBody: Phaser.Physics.Arcade.Body,
  ) {
    const fromX = playerBody.center.x - runtime.originX;
    const fromY = playerBody.center.y - runtime.originY;
    const targetX = this.pointerWorld.x - runtime.originX;
    const targetY = this.pointerWorld.y - runtime.originY;
    const shot = raycastPortalShot(
      runtime.grid,
      runtime.pair,
      this.tapPortalColor,
      fromX,
      fromY,
      targetX,
      targetY,
      undefined,
      runtime.liveObstacles,
    );
    return {
      path: shot.path,
      canPlace: shot.outcome === 'placed',
      color: this.tapPortalColor,
    };
  }

  private drawSpriteOnCanvas(
    ctx: CanvasRenderingContext2D,
    sprite: Phaser.GameObjects.Sprite,
    originX: number,
    originY: number,
  ): void {
    if (!sprite.active || !sprite.visible || sprite.alpha <= 0) return;
    const frame = sprite.frame;
    const sourceImage = frame?.source?.image as CanvasImageSource | undefined;
    if (!frame || !sourceImage) return;

    const drawW = frame.cutWidth * Math.abs(sprite.scaleX);
    const drawH = frame.cutHeight * Math.abs(sprite.scaleY);
    const lx = sprite.x - originX;
    const ly = sprite.y - originY;

    ctx.save();
    ctx.translate(lx, ly);
    if (sprite.flipX) ctx.scale(-1, 1);
    if (sprite.rotation) ctx.rotate(sprite.rotation);
    ctx.globalAlpha = sprite.alpha;
    ctx.drawImage(
      sourceImage,
      frame.cutX,
      frame.cutY,
      frame.cutWidth,
      frame.cutHeight,
      -drawW * sprite.originX,
      -drawH * sprite.originY,
      drawW,
      drawH,
    );
    ctx.restore();
  }

  private drawRoomSpritesIntoPortalWindow(
    ctx: CanvasRenderingContext2D,
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    runtime: RoomSpatialRuntime,
  ): void {
    for (const liveObject of loadedRoom.liveObjects) {
      this.drawSpriteOnCanvas(ctx, liveObject.sprite, runtime.originX, runtime.originY);
    }
    const playerSprite = this.host.getPlayerSprite();
    if (playerSprite) {
      this.drawSpriteOnCanvas(ctx, playerSprite, runtime.originX, runtime.originY);
    }
  }
}
