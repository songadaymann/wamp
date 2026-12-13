import type Phaser from 'phaser';
import {
  decodeTileDataValue,
  FLUID_SENSOR_OBJECT_ID,
  PHASE_FIZZLER_OBJECT_ID,
  PORTAL_GUN_OBJECT_ID,
  ROOM_HEIGHT,
  ROOM_WIDTH,
  SPECIAL_TILE_LOCAL_INDICES,
  SPECIAL_TILESET_FIRST_GID,
} from '../../config';
import type { RoomSnapshot } from '../../persistence/roomModel';
import type { TetherVibeSpatialSnapshot } from '../../visuals/tetherVibeLoader';
import type { LoadedRoomObject } from './liveObjects';
import type {
  OverworldSpatialPortalFluidController,
  OverworldSpatialPortalFluidHost,
} from './spatialPortalFluidController';
import type { LoadedFullRoom } from './worldStreaming';

const MIN_SPATIAL_GID = SPECIAL_TILESET_FIRST_GID + SPECIAL_TILE_LOCAL_INDICES.portalWall;
const MAX_SPATIAL_GID = SPECIAL_TILESET_FIRST_GID + SPECIAL_TILE_LOCAL_INDICES.dynamicLava;

function roomNeedsSpatialPortalsOrFluids(room: RoomSnapshot): boolean {
  for (let ty = 0; ty < ROOM_HEIGHT; ty += 1) {
    const row = room.tileData.terrain[ty];
    if (!row) continue;
    for (let tx = 0; tx < ROOM_WIDTH; tx += 1) {
      const gid = decodeTileDataValue(row[tx]).gid;
      if (gid >= MIN_SPATIAL_GID && gid <= MAX_SPATIAL_GID) return true;
    }
  }
  return room.placedObjects.some(
    (o) =>
      o.id === PORTAL_GUN_OBJECT_ID ||
      o.id === FLUID_SENSOR_OBJECT_ID ||
      o.id === PHASE_FIZZLER_OBJECT_ID,
  );
}

/**
 * Lazy-loads the spatial portal + 2D SPH metaball fluid controller on demand
 * only when an active room actually uses Portal Walls, Dynamic Fluids, or a Portal Gun,
 * keeping WAMP's initial boot JS bundle under budget.
 */
export class LazySpatialPortalFluidController<TEdgeWall = unknown> {
  private instance: OverworldSpatialPortalFluidController<TEdgeWall> | null = null;
  private loading = false;
  private destroyed = false;

  constructor(private readonly host: OverworldSpatialPortalFluidHost<TEdgeWall>) {}

  isPortalWallTileCarved(worldX: number, worldY: number): boolean {
    return this.instance?.isPortalWallTileCarved(worldX, worldY) ?? false;
  }

  isBodyInDynamicWater(body: Phaser.Physics.Arcade.Body): boolean {
    return this.instance?.isBodyInDynamicWater(body) ?? false;
  }

  consumeTetherVibeSnapshot(roomId: string): TetherVibeSpatialSnapshot | null {
    return this.instance?.consumeTetherVibeSnapshot(roomId) ?? null;
  }

  update(): void {
    if (this.destroyed) return;
    if (this.instance) {
      this.instance.update();
      return;
    }
    if (this.loading || this.host.getMode() !== 'play') return;

    for (const loadedRoom of this.host.getLoadedFullRooms()) {
      if (loadedRoom.runtimeSuspended === true) continue;
      if (roomNeedsSpatialPortalsOrFluids(loadedRoom.room)) {
        this.beginLoad();
        return;
      }
    }
  }

  handleFullRoomDestroyed(roomId: string): void {
    this.instance?.handleFullRoomDestroyed(roomId);
  }

  resetForRoom(loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>): void {
    this.instance?.resetForRoom(loadedRoom);
  }

  resetAll(): void {
    this.instance?.resetAll();
  }

  destroy(): void {
    this.destroyed = true;
    this.instance?.destroy();
    this.instance = null;
  }

  private beginLoad(): void {
    this.loading = true;
    void import('./spatialPortalFluidController')
      .then(({ OverworldSpatialPortalFluidController }) => {
        if (this.destroyed) return;
        this.instance = new OverworldSpatialPortalFluidController(this.host);
        if (this.host.getMode() === 'play') {
          this.instance.update();
        }
      })
      .catch((error) => {
        this.loading = false;
        console.warn('Failed to load spatial portal/fluid controller.', error);
      });
  }
}
