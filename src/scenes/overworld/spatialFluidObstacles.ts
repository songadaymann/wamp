import Phaser from 'phaser';
import {
  decodeTileDataValue,
  isPushableObjectConfig,
  isRollingBallObjectId,
  isSolidRuntimeObjectConfig,
  isSpecialTileKindGid,
  isTrianglePieceObjectId,
  ROOM_HEIGHT,
  ROOM_WIDTH,
  TILE_SIZE,
} from '../../config';
import type {
  FluidDisplacerRect,
  FluidForceZone,
  FluidSolidRect,
  FluidTriangleSolid,
} from '../../fluids/model';
import type { RoomSnapshot } from '../../persistence/roomModel';
import type { LoadedRoomObject } from './liveObjects';

export interface CollectedRoomFluidObstacles {
  solidRects: FluidSolidRect[];
  triangles: FluidTriangleSolid[];
  displacers: FluidDisplacerRect[];
  forceZones: FluidForceZone[];
}

export function createEmptyFluidObstacles(): CollectedRoomFluidObstacles {
  return {
    solidRects: [],
    triangles: [],
    displacers: [],
    forceZones: [],
  };
}

/**
 * Extracts static special-tile force zones (wind, conveyors, bounce tiles) once per room.
 */
export function extractStaticTileForceZones(room: RoomSnapshot): FluidForceZone[] {
  const zones: FluidForceZone[] = [];
  for (let ty = 0; ty < ROOM_HEIGHT; ty += 1) {
    const row = room.tileData.terrain[ty];
    if (!row) continue;
    for (let tx = 0; tx < ROOM_WIDTH; tx += 1) {
      const decoded = decodeTileDataValue(row[tx]);
      if (decoded.gid <= 0) continue;
      const left = tx * TILE_SIZE;
      const top = ty * TILE_SIZE;
      const right = left + TILE_SIZE;
      const bottom = top + TILE_SIZE;

      if (isSpecialTileKindGid(decoded.gid, 'windLeft')) {
        zones.push({ left, right, top, bottom, kind: 'wind', fx: -460, fy: 0 });
      } else if (isSpecialTileKindGid(decoded.gid, 'windRight')) {
        zones.push({ left, right, top, bottom, kind: 'wind', fx: 460, fy: 0 });
      } else if (isSpecialTileKindGid(decoded.gid, 'conveyorLeft')) {
        // Slightly expanded above/below so pooled fluid riding the belt is carried along.
        zones.push({ left, right, top: top - 6, bottom: bottom + 6, kind: 'conveyor', fx: -260, fy: 0 });
      } else if (isSpecialTileKindGid(decoded.gid, 'conveyorRight')) {
        zones.push({ left, right, top: top - 6, bottom: bottom + 6, kind: 'conveyor', fx: 260, fy: 0 });
      } else if (isSpecialTileKindGid(decoded.gid, 'bounce')) {
        zones.push({ left: left - 2, right: right + 2, top: top - 5, bottom: bottom + 5, kind: 'bounce', fx: 0, fy: -340 });
      }
    }
  }
  return zones;
}

/**
 * Populates reusable obstacle & force-zone arrays in room-local coordinates for one frame:
 * - Closed doors, trapdoors, blast doors, barricades, bridges, solid switch/rhythm blocks,
 *   intact brick boxes, moving platforms, log walls, cages, chests, solid custom sprites -> `solidRects`
 * - Diagonal triangle ramps -> `triangles`
 * - Buoyant pushable crates -> `displacers` (soft Archimedes displacement)
 * - Bounce pads, sideways/diagonal springs, tornados, and static tile zones -> `forceZones`
 */
export function collectLiveFluidObstacles(
  liveObjects: readonly LoadedRoomObject[],
  staticTileForceZones: readonly FluidForceZone[],
  originX: number,
  originY: number,
  out: CollectedRoomFluidObstacles,
): CollectedRoomFluidObstacles {
  out.solidRects.length = 0;
  out.triangles.length = 0;
  out.displacers.length = 0;
  out.forceZones.length = 0;

  for (const zone of staticTileForceZones) {
    out.forceZones.push(zone);
  }

  for (const liveObject of liveObjects) {
    if (!liveObject.sprite.active || !liveObject.sprite.visible) continue;
    const id = liveObject.config.id;

    // 1. Diagonal Triangle Ramps (convert world-space anchor into room-local coordinates)
    if (isTrianglePieceObjectId(id) && liveObject.triangle) {
      out.triangles.push({
        anchorX: liveObject.triangle.anchorX - originX,
        anchorY: liveObject.triangle.anchorY - originY,
        legX: liveObject.triangle.legX,
        legY: liveObject.triangle.legY,
      });
      continue;
    }

    // 2. Interactive Force Objects (Bounce Pads, Springs, Tornados)
    if (id === 'bounce_pad' || id === 'spring_side' || id === 'spring_diagonal' || id === 'tornado' || id === 'tornado_sand') {
      const b = liveObject.sprite.getBounds();
      const left = b.left - originX;
      const right = b.right - originX;
      const top = b.top - originY;
      const bottom = b.bottom - originY;
      const facingSign = liveObject.sprite.flipX ? -1 : 1;

      if (id === 'bounce_pad') {
        out.forceZones.push({ left, right, top: top - 4, bottom, kind: 'bounce', fx: 0, fy: -380 });
      } else if (id === 'spring_side') {
        const dir = liveObject.config.facingDirection === 'left' ? -facingSign : facingSign;
        out.forceZones.push({ left: left - 3, right: right + 3, top, bottom, kind: 'bounce', fx: dir * 340, fy: -65 });
      } else if (id === 'spring_diagonal') {
        const dir = liveObject.config.facingDirection === 'left' ? -facingSign : facingSign;
        out.forceZones.push({ left: left - 3, right: right + 3, top: top - 3, bottom, kind: 'bounce', fx: dir * 290, fy: -310 });
      } else {
        out.forceZones.push({ left, right, top, bottom, kind: 'tornado', fx: 0, fy: -1150 });
      }
      continue;
    }

    const body = liveObject.sprite.body as
      | Phaser.Physics.Arcade.Body
      | Phaser.Physics.Arcade.StaticBody
      | null;
    if (!body || !body.enable || body.width <= 0 || body.height <= 0) continue;

    const left = body.x - originX;
    const top = body.y - originY;
    const right = left + body.width;
    const bottom = top + body.height;
    const vx = 'velocity' in body ? body.velocity.x : 0;
    const vy = 'velocity' in body ? body.velocity.y : 0;

    // 3. Softly Displacing Buoyant Crates
    if (isPushableObjectConfig(liveObject.config)) {
      out.displacers.push({ left, right, top, bottom, vx, vy });
      continue;
    }

    // 4. Rolling Balls & NPCs don't act as static fluid walls
    if (isRollingBallObjectId(id) || liveObject.config.category === 'npc') {
      continue;
    }

    // 5. All Solid Runtime Objects (closed doors/trapdoors, solid switch/rhythm blocks,
    // intact brick boxes, moving platforms, barricades, bridges, log walls, cages, chests, custom solids)
    if (isSolidRuntimeObjectConfig(liveObject.config)) {
      out.solidRects.push({ left, right, top, bottom, vx, vy });
    }
  }

  return out;
}
