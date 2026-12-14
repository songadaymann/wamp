import { pointInTriangle, triangleVertices } from '../config/trianglePiece';
import {
  DEFAULT_PORTAL_SPAN_TILES,
  getNormalAngleRad,
  getNormalVector,
  getOppositePortalColor,
  getTangentVector,
  isPortalPairLinked,
  type PortalColor,
  type PortalCrossingResult,
  type PortalEntityBounds,
  type PortalGhostTransform,
  type PortalNormal,
  type PortalPairState,
  type PortalShotObstacles,
  type PortalShotResult,
  type PortalTileCoord,
  type PortalTileGrid,
  type PortalVector2,
  type SpatialPortal,
} from './model';

const RAY_DYNAMIC_STEP_PX = 2;
const DEFAULT_MAX_RAY_DISTANCE_PX = 1400;
const DEFAULT_MAX_MIRROR_BOUNCES = 8;
const REFLECT_SURFACE_EPSILON = 1e-3;
const DEFAULT_MIN_EXIT_SPEED = 110;
const MAX_PORTAL_EXIT_SPEED = 760;

/**
 * Builds a SpatialPortal anchored at `(anchorTx, anchorTy)` spanning `spanTiles`
 * along the positive grid tangent (`+x` for horizontal surfaces, `+y` for vertical).
 */
export function createSpatialPortal(
  color: PortalColor,
  anchorTx: number,
  anchorTy: number,
  normal: PortalNormal,
  tileSize: number,
  spanTiles = DEFAULT_PORTAL_SPAN_TILES,
  preOpened = false,
): SpatialPortal {
  const n = getNormalVector(normal);
  const horizontal = normal === 'up' || normal === 'down';
  const carvedTiles: PortalTileCoord[] = [];
  const frontTiles: PortalTileCoord[] = [];

  for (let i = 0; i < spanTiles; i += 1) {
    const tx = horizontal ? anchorTx + i : anchorTx;
    const ty = horizontal ? anchorTy : anchorTy + i;
    carvedTiles.push({ tx, ty });
    frontTiles.push({ tx: tx + n.x, ty: ty + n.y });
  }

  let worldX: number;
  let worldY: number;
  if (horizontal) {
    worldX = (anchorTx + spanTiles * 0.5) * tileSize;
    worldY = normal === 'up' ? anchorTy * tileSize : (anchorTy + 1) * tileSize;
  } else {
    worldX = normal === 'left' ? anchorTx * tileSize : (anchorTx + 1) * tileSize;
    worldY = (anchorTy + spanTiles * 0.5) * tileSize;
  }

  return {
    color,
    anchorTx,
    anchorTy,
    normal,
    spanTiles,
    worldX,
    worldY,
    mouthLengthPx: spanTiles * tileSize,
    carvedTiles,
    frontTiles,
    openProgress: preOpened ? 1 : 0,
    bloom: 0.2,
    preOpened,
  };
}

function portalsOverlap(a: SpatialPortal, b: SpatialPortal): boolean {
  for (const tileA of a.carvedTiles) {
    for (const tileB of b.carvedTiles) {
      if (tileA.tx === tileB.tx && tileA.ty === tileB.ty) {
        return true;
      }
    }
  }
  return false;
}

function canPlacePortalAt(
  grid: PortalTileGrid,
  anchorTx: number,
  anchorTy: number,
  normal: PortalNormal,
  spanTiles: number,
  otherPortal: SpatialPortal | null,
  color: PortalColor,
): SpatialPortal | null {
  const candidate = createSpatialPortal(color, anchorTx, anchorTy, normal, grid.tileSize, spanTiles);

  for (const tile of candidate.carvedTiles) {
    if (tile.tx < 0 || tile.ty < 0 || tile.tx >= grid.width || tile.ty >= grid.height) {
      return null;
    }
    if (grid.getCell(tile.tx, tile.ty) !== 'portal_wall') {
      return null;
    }
  }

  for (const front of candidate.frontTiles) {
    if (front.tx < 0 || front.ty < 0 || front.tx >= grid.width || front.ty >= grid.height) {
      return null;
    }
    if (grid.getCell(front.tx, front.ty) !== 'empty') {
      return null;
    }
  }

  if (otherPortal && portalsOverlap(candidate, otherPortal)) {
    return null;
  }

  return candidate;
}

/**
 * Tries to snap a `spanTiles` portal near the hit Portal Wall cell `(hitTx, hitTy)`,
 * nudging along the wall tangent if the shot landed near a corner.
 */
function snapPortalToSurface(
  grid: PortalTileGrid,
  color: PortalColor,
  hitTx: number,
  hitTy: number,
  hitX: number,
  hitY: number,
  normal: PortalNormal,
  pair: PortalPairState,
  spanTiles = DEFAULT_PORTAL_SPAN_TILES,
): SpatialPortal | null {
  const other = pair[getOppositePortalColor(color)];
  const horizontal = normal === 'up' || normal === 'down';
  const tileSize = grid.tileSize;
  const localCoord = horizontal
    ? (hitX - hitTx * tileSize) / tileSize
    : (hitY - hitTy * tileSize) / tileSize;

  // Prefer the span whose center is closest to the exact hit position.
  const preferOffset = localCoord >= 0.5 ? 0 : -1;
  const offsets = preferOffset === 0 ? [0, -1, 1, -2] : [-1, 0, -2, 1];

  for (const offset of offsets) {
    const anchorTx = horizontal ? hitTx + offset : hitTx;
    const anchorTy = horizontal ? hitTy : hitTy + offset;
    const fitted = canPlacePortalAt(grid, anchorTx, anchorTy, normal, spanTiles, other, color);
    if (fitted) {
      return fitted;
    }
  }

  return null;
}

function pointHitsDynamicObstacle(
  x: number,
  y: number,
  obstacles: PortalShotObstacles | undefined,
): boolean {
  if (!obstacles) return false;
  if (obstacles.solidRects) {
    for (const r of obstacles.solidRects) {
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
        return true;
      }
    }
  }
  if (obstacles.triangles) {
    for (const t of obstacles.triangles) {
      const tri = triangleVertices(t.anchorX, t.anchorY, t.legX, t.legY);
      if (pointInTriangle({ x, y }, tri.rightAngle, tri.horizontal, tri.vertical)) {
        return true;
      }
    }
  }
  return false;
}

function findDynamicObstacleHitOnSegment(
  startX: number,
  startY: number,
  dirX: number,
  dirY: number,
  tStart: number,
  tEnd: number,
  obstacles: PortalShotObstacles | undefined,
): number | null {
  if (!obstacles) return null;
  if (
    (!obstacles.solidRects || obstacles.solidRects.length === 0) &&
    (!obstacles.triangles || obstacles.triangles.length === 0)
  ) {
    return null;
  }
  for (let t = tStart + RAY_DYNAMIC_STEP_PX; t < tEnd; t += RAY_DYNAMIC_STEP_PX) {
    if (pointHitsDynamicObstacle(startX + dirX * t, startY + dirY * t, obstacles)) {
      return t;
    }
  }
  if (tEnd > tStart && pointHitsDynamicObstacle(startX + dirX * tEnd, startY + dirY * tEnd, obstacles)) {
    return tEnd;
  }
  return null;
}

interface ReflectiveRayTraceResult {
  hitKind: 'portal_wall' | 'solid' | 'fizzler' | 'dynamic' | 'bounds' | 'max_bounces' | 'max_distance';
  hitX: number;
  hitY: number;
  hitTx: number;
  hitTy: number;
  normal: PortalNormal | null;
  path: PortalVector2[];
  bounces: number;
}

/**
 * Exact DDA ray tracer with specular reflection (`angle_out === angle_in`) off `mirror` tiles.
 * Shared foundation for both portal shots and future focused light-beam puzzles.
 */
function traceReflectiveRay(
  grid: PortalTileGrid,
  originX: number,
  originY: number,
  unitDirX: number,
  unitDirY: number,
  maxDistancePx: number,
  maxBounces: number,
  obstacles?: PortalShotObstacles,
): ReflectiveRayTraceResult {
  const tileSize = grid.tileSize;
  const path: PortalVector2[] = [{ x: originX, y: originY }];
  let curX = originX;
  let curY = originY;
  let dirX = unitDirX;
  let dirY = unitDirY;
  let remainingDist = maxDistancePx;
  let bounces = 0;

  for (let seg = 0; seg <= maxBounces; seg += 1) {
    let tx = Math.floor(curX / tileSize);
    let ty = Math.floor(curY / tileSize);

    if (tx < 0 || ty < 0 || tx >= grid.width || ty >= grid.height) {
      return {
        hitKind: 'bounds',
        hitX: curX,
        hitY: curY,
        hitTx: tx,
        hitTy: ty,
        normal: null,
        path,
        bounces,
      };
    }

    const stepX = dirX > 1e-9 ? 1 : dirX < -1e-9 ? -1 : 0;
    const stepY = dirY > 1e-9 ? 1 : dirY < -1e-9 ? -1 : 0;
    const tDeltaX = stepX !== 0 ? tileSize / Math.abs(dirX) : Number.POSITIVE_INFINITY;
    const tDeltaY = stepY !== 0 ? tileSize / Math.abs(dirY) : Number.POSITIVE_INFINITY;
    const nextBoundaryX = stepX > 0 ? (tx + 1) * tileSize : tx * tileSize;
    const nextBoundaryY = stepY > 0 ? (ty + 1) * tileSize : ty * tileSize;
    let tMaxX = stepX !== 0 ? (nextBoundaryX - curX) / dirX : Number.POSITIVE_INFINITY;
    let tMaxY = stepY !== 0 ? (nextBoundaryY - curY) / dirY : Number.POSITIVE_INFINITY;
    let segT = 0;
    let reflected = false;

    while (segT < remainingDist) {
      const nextBoundaryT = Math.min(tMaxX, tMaxY);
      const clampedT = Math.min(nextBoundaryT, remainingDist);
      const dynHitT = findDynamicObstacleHitOnSegment(
        curX,
        curY,
        dirX,
        dirY,
        segT,
        clampedT,
        obstacles,
      );
      if (dynHitT !== null) {
        const hx = curX + dirX * dynHitT;
        const hy = curY + dirY * dynHitT;
        path.push({ x: hx, y: hy });
        return {
          hitKind: 'dynamic',
          hitX: hx,
          hitY: hy,
          hitTx: Math.floor(hx / tileSize),
          hitTy: Math.floor(hy / tileSize),
          normal: null,
          path,
          bounces,
        };
      }

      if (remainingDist < nextBoundaryT) {
        const endX = curX + dirX * remainingDist;
        const endY = curY + dirY * remainingDist;
        path.push({ x: endX, y: endY });
        return {
          hitKind: 'max_distance',
          hitX: endX,
          hitY: endY,
          hitTx: Math.floor(endX / tileSize),
          hitTy: Math.floor(endY / tileSize),
          normal: null,
          path,
          bounces,
        };
      }

      let hitT: number;
      let hitNormal: PortalNormal;
      if (stepX !== 0 && stepY !== 0 && Math.abs(tMaxX - tMaxY) < 1e-5) {
        hitT = tMaxX;
        tx += stepX;
        ty += stepY;
        tMaxX += tDeltaX;
        tMaxY += tDeltaY;
        // On an exact tile corner seam, reflect off the exposed flat face rather than a buried seam.
        const prevXEmpty = grid.getCell(tx - stepX, ty) === 'empty';
        const prevYEmpty = grid.getCell(tx, ty - stepY) === 'empty';
        if (prevYEmpty && !prevXEmpty) {
          hitNormal = stepY > 0 ? 'up' : 'down';
        } else if (prevXEmpty && !prevYEmpty) {
          hitNormal = stepX > 0 ? 'left' : 'right';
        } else {
          hitNormal = Math.abs(dirX) >= Math.abs(dirY)
            ? (stepX > 0 ? 'left' : 'right')
            : (stepY > 0 ? 'up' : 'down');
        }
      } else if (tMaxX < tMaxY) {
        hitT = tMaxX;
        tx += stepX;
        tMaxX += tDeltaX;
        hitNormal = stepX > 0 ? 'left' : 'right';
      } else {
        hitT = tMaxY;
        ty += stepY;
        tMaxY += tDeltaY;
        hitNormal = stepY > 0 ? 'up' : 'down';
      }

      segT = hitT;
      const hitX = curX + dirX * hitT;
      const hitY = curY + dirY * hitT;

      if (tx < 0 || ty < 0 || tx >= grid.width || ty >= grid.height) {
        path.push({ x: hitX, y: hitY });
        return {
          hitKind: 'bounds',
          hitX,
          hitY,
          hitTx: tx,
          hitTy: ty,
          normal: hitNormal,
          path,
          bounces,
        };
      }

      const cell = grid.getCell(tx, ty);
      if (cell === 'empty') {
        continue;
      }

      path.push({ x: hitX, y: hitY });

      if (cell === 'mirror') {
        if (bounces >= maxBounces) {
          return {
            hitKind: 'max_bounces',
            hitX,
            hitY,
            hitTx: tx,
            hitTy: ty,
            normal: hitNormal,
            path,
            bounces,
          };
        }
        // Specular reflection: outgoing angle equals incoming angle across the mirror face normal.
        if (hitNormal === 'left' || hitNormal === 'right') {
          dirX = -dirX;
        } else {
          dirY = -dirY;
        }
        // Step slightly along the reflected ray so it stays mathematically collinear with (hitX, hitY)
        // while cleanly exiting the mirror face into open air.
        curX = hitX + dirX * REFLECT_SURFACE_EPSILON;
        curY = hitY + dirY * REFLECT_SURFACE_EPSILON;
        remainingDist -= hitT + REFLECT_SURFACE_EPSILON;
        bounces += 1;
        reflected = true;
        break;
      }

      return {
        hitKind: cell,
        hitX,
        hitY,
        hitTx: tx,
        hitTy: ty,
        normal: hitNormal,
        path,
        bounces,
      };
    }

    if (!reflected) {
      break;
    }
  }

  const last = path[path.length - 1];
  return {
    hitKind: 'max_distance',
    hitX: last.x,
    hitY: last.y,
    hitTx: Math.floor(last.x / tileSize),
    hitTy: Math.floor(last.y / tileSize),
    normal: null,
    path,
    bounces,
  };
}

/**
 * Casts a portal shot from `(originX, originY)` toward `(targetX, targetY)`.
 * Bounces specularly off `mirror` tiles, opens on `portal_wall`, fizzles on `fizzler`,
 * and is blocked by regular `solid` walls or dynamic obstacles (closed doors, ramps, etc.).
 */
export function raycastPortalShot(
  grid: PortalTileGrid,
  pair: PortalPairState,
  color: PortalColor,
  originX: number,
  originY: number,
  targetX: number,
  targetY: number,
  maxDistancePx = DEFAULT_MAX_RAY_DISTANCE_PX,
  obstacles?: PortalShotObstacles,
  maxBounces = DEFAULT_MAX_MIRROR_BOUNCES,
): PortalShotResult {
  const rawDx = targetX - originX;
  const rawDy = targetY - originY;
  const len = Math.hypot(rawDx, rawDy);
  if (len < 1e-3) {
    return {
      hit: false,
      outcome: 'miss',
      hitX: originX,
      hitY: originY,
      normal: null,
      portal: null,
      path: [{ x: originX, y: originY }],
      bounces: 0,
    };
  }

  const trace = traceReflectiveRay(
    grid,
    originX,
    originY,
    rawDx / len,
    rawDy / len,
    maxDistancePx,
    maxBounces,
    obstacles,
  );

  if (trace.hitKind === 'max_distance') {
    return {
      hit: false,
      outcome: 'miss',
      hitX: trace.hitX,
      hitY: trace.hitY,
      normal: null,
      portal: null,
      path: trace.path,
      bounces: trace.bounces,
    };
  }
  if (trace.hitKind === 'fizzler') {
    return {
      hit: true,
      outcome: 'fizzled',
      hitX: trace.hitX,
      hitY: trace.hitY,
      normal: trace.normal,
      portal: null,
      path: trace.path,
      bounces: trace.bounces,
    };
  }
  if (trace.hitKind !== 'portal_wall' || !trace.normal) {
    return {
      hit: true,
      outcome: 'blocked',
      hitX: trace.hitX,
      hitY: trace.hitY,
      normal: trace.normal,
      portal: null,
      path: trace.path,
      bounces: trace.bounces,
    };
  }

  const portal = snapPortalToSurface(
    grid,
    color,
    trace.hitTx,
    trace.hitTy,
    trace.hitX,
    trace.hitY,
    trace.normal,
    pair,
  );
  if (!portal) {
    return {
      hit: true,
      outcome: 'no_fit',
      hitX: trace.hitX,
      hitY: trace.hitY,
      normal: trace.normal,
      portal: null,
      path: trace.path,
      bounces: trace.bounces,
    };
  }

  return {
    hit: true,
    outcome: 'placed',
    hitX: trace.hitX,
    hitY: trace.hitY,
    normal: portal.normal,
    portal,
    path: trace.path,
    bounces: trace.bounces,
  };
}

/**
 * Returns true if tile `(tx, ty)` is currently carved open by a linked portal pair.
 * A single unlinked portal never carves solid collision so players cannot fall into walls.
 */
export function isTileCarvedByPortals(pair: PortalPairState, tx: number, ty: number): boolean {
  if (!isPortalPairLinked(pair)) {
    return false;
  }
  const portals = [pair.blue!, pair.orange!];
  for (const portal of portals) {
    for (const tile of portal.carvedTiles) {
      if (tile.tx === tx && tile.ty === ty) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Rotation angle (radians) that aligns a view looking INTO `entry` so it matches
 * looking OUT OF `exit`.
 */
export function getPortalViewRotationRad(entry: SpatialPortal, exit: SpatialPortal): number {
  // Align exit's outward normal (+exit.normal) with entry's inward direction (-entry.normal).
  const inAngle = getNormalAngleRad(entry.normal) + Math.PI;
  const outAngle = getNormalAngleRad(exit.normal);
  let delta = inAngle - outAngle;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

/**
 * Transforms a world-space point crossing from `entry` to `exit`.
 * Normal depth flips across the portal plane so penetrating slightly behind `entry`
 * emerges cleanly in front of `exit`.
 */
function transformPointThroughPortal(
  entry: SpatialPortal,
  exit: SpatialPortal,
  x: number,
  y: number,
  extraExitClearancePx = 0,
): PortalVector2 {
  const nIn = getNormalVector(entry.normal);
  const tIn = getTangentVector(entry.normal);
  const nOut = getNormalVector(exit.normal);
  const tOut = getTangentVector(exit.normal);

  const relX = x - entry.worldX;
  const relY = y - entry.worldY;
  const localNormal = relX * nIn.x + relY * nIn.y;
  const localTangent = relX * tIn.x + relY * tIn.y;

  const outNormalDist = -localNormal + extraExitClearancePx;
  // Preserve natural 2D tangent orientation when both portals face the same direction
  // (e.g. floor->floor keeps left-to-right; wall->wall keeps up-to-down).
  const tangentSign = entry.normal === exit.normal ? 1 : -1;
  const outTangentDist = localTangent * tangentSign;

  return {
    x: exit.worldX + nOut.x * outNormalDist + tOut.x * outTangentDist,
    y: exit.worldY + nOut.y * outNormalDist + tOut.y * outTangentDist,
  };
}

/**
 * Rotates velocity from `entry` into `exit`, conserving momentum across normals.
 * Enforces a minimum outward speed (`minExitSpeed`) so floor-to-floor or low-speed
 * crossings always clear the exit mouth cleanly.
 */
export function transformVelocityThroughPortal(
  entry: SpatialPortal,
  exit: SpatialPortal,
  vx: number,
  vy: number,
  minExitSpeed = DEFAULT_MIN_EXIT_SPEED,
): PortalVector2 {
  const nIn = getNormalVector(entry.normal);
  const tIn = getTangentVector(entry.normal);
  const nOut = getNormalVector(exit.normal);
  const tOut = getTangentVector(exit.normal);

  // Incoming speed into the wall (positive when traveling against outward normal).
  const inSpeed = -(vx * nIn.x + vy * nIn.y);
  const tangentSpeed = vx * tIn.x + vy * tIn.y;

  const exitNormalSpeed = Math.min(MAX_PORTAL_EXIT_SPEED, Math.max(minExitSpeed, inSpeed));
  const tangentSign = entry.normal === exit.normal ? 1 : -1;
  const clampedTangent = Math.max(
    -MAX_PORTAL_EXIT_SPEED,
    Math.min(MAX_PORTAL_EXIT_SPEED, tangentSpeed * tangentSign),
  );

  return {
    x: nOut.x * exitNormalSpeed + tOut.x * clampedTangent,
    y: nOut.y * exitNormalSpeed + tOut.y * clampedTangent,
  };
}

function getLocalMouthCoords(
  portal: SpatialPortal,
  centerX: number,
  centerY: number,
): { normalDist: number; tangentDist: number } {
  const n = getNormalVector(portal.normal);
  const t = getTangentVector(portal.normal);
  const relX = centerX - portal.worldX;
  const relY = centerY - portal.worldY;
  return {
    normalDist: relX * n.x + relY * n.y,
    tangentDist: relX * t.x + relY * t.y,
  };
}

/**
 * Checks whether an entity is currently crossing into either portal of a linked pair.
 * Triggers once the entity's leading edge enters past the carved mouth plane while moving inward.
 */
export function checkPortalCrossing(
  pair: PortalPairState,
  bounds: PortalEntityBounds,
  velocity: PortalVector2,
  minExitSpeed = DEFAULT_MIN_EXIT_SPEED,
): PortalCrossingResult | null {
  if (!isPortalPairLinked(pair)) {
    return null;
  }

  const centerX = bounds.x + bounds.width * 0.5;
  const centerY = bounds.y + bounds.height * 0.5;
  const portals: [SpatialPortal, SpatialPortal][] = [
    [pair.blue!, pair.orange!],
    [pair.orange!, pair.blue!],
  ];

  for (const [entry, exit] of portals) {
    const nIn = getNormalVector(entry.normal);
    const { normalDist, tangentDist } = getLocalMouthCoords(entry, centerX, centerY);
    const halfTangentAllowance = entry.mouthLengthPx * 0.5 - 2;
    if (Math.abs(tangentDist) > halfTangentAllowance) {
      continue;
    }

    const halfDepthAlongNormal =
      entry.normal === 'up' || entry.normal === 'down' ? bounds.height * 0.5 : bounds.width * 0.5;
    const inwardSpeed = -(velocity.x * nIn.x + velocity.y * nIn.y);

    // Cross when center crosses near/past the mouth plane (or penetrated inside the carved cavity)
    // while moving into the portal.
    if (normalDist <= halfDepthAlongNormal * 0.35 && normalDist >= -halfDepthAlongNormal - 14 && inwardSpeed > 15) {
      const exitHalfDepth =
        exit.normal === 'up' || exit.normal === 'down' ? bounds.height * 0.5 : bounds.width * 0.5;
      const exitPos = transformPointThroughPortal(
        entry,
        exit,
        centerX,
        centerY,
        exitHalfDepth + 3,
      );
      // Clamp exit tangent offset to stay safely inside the exit portal mouth.
      const tOut = getTangentVector(exit.normal);
      const nOut = getNormalVector(exit.normal);
      const exitLocal = getLocalMouthCoords(exit, exitPos.x, exitPos.y);
      const maxExitTangent = Math.max(0, exit.mouthLengthPx * 0.5 - Math.min(bounds.width, bounds.height) * 0.45);
      const clampedTangent = Math.max(-maxExitTangent, Math.min(maxExitTangent, exitLocal.tangentDist));
      const clampedNormal = Math.max(exitHalfDepth + 2, exitLocal.normalDist);

      const finalX = exit.worldX + nOut.x * clampedNormal + tOut.x * clampedTangent;
      const finalY = exit.worldY + nOut.y * clampedNormal + tOut.y * clampedTangent;
      const exitVel = transformVelocityThroughPortal(entry, exit, velocity.x, velocity.y, minExitSpeed);

      return {
        crossed: true,
        entry,
        exit,
        x: finalX,
        y: finalY,
        vx: exitVel.x,
        vy: exitVel.y,
        rotationDeltaRad: getPortalViewRotationRad(entry, exit),
      };
    }
  }

  return null;
}

/**
 * Returns a mirrored ghost transform if an entity is straddling or closely approaching
 * a linked portal mouth so we can render it emerging simultaneously on the other side.
 */
export function getPortalStraddleGhost(
  pair: PortalPairState,
  bounds: PortalEntityBounds,
): PortalGhostTransform | null {
  if (!isPortalPairLinked(pair)) {
    return null;
  }

  const centerX = bounds.x + bounds.width * 0.5;
  const centerY = bounds.y + bounds.height * 0.5;
  const portals: [SpatialPortal, SpatialPortal][] = [
    [pair.blue!, pair.orange!],
    [pair.orange!, pair.blue!],
  ];

  for (const [entry, exit] of portals) {
    const { normalDist, tangentDist } = getLocalMouthCoords(entry, centerX, centerY);
    const halfDepth =
      entry.normal === 'up' || entry.normal === 'down' ? bounds.height * 0.5 : bounds.width * 0.5;
    if (
      Math.abs(tangentDist) <= entry.mouthLengthPx * 0.5 + 4 &&
      normalDist <= halfDepth + 12 &&
      normalDist >= -halfDepth - 12
    ) {
      const mirrored = transformPointThroughPortal(entry, exit, centerX, centerY, 0);
      return {
        entryColor: entry.color,
        exitColor: exit.color,
        x: mirrored.x,
        y: mirrored.y,
        rotationDeltaRad: getPortalViewRotationRad(entry, exit),
      };
    }
  }

  return null;
}

/**
 * Updates portal pop-in and dynamic Link-Loop-style "living window" bloom
 * based on proximity to actors or active fluid transfer.
 */
export function updatePortalAnimations(
  pair: PortalPairState,
  dtSec: number,
  focusPoints: readonly PortalVector2[],
  fluidFlowActivity = 0,
): void {
  const portals = [pair.blue, pair.orange];
  const linked = isPortalPairLinked(pair);

  for (const portal of portals) {
    if (!portal) continue;
    portal.openProgress = Math.min(1, portal.openProgress + dtSec * 5.2);

    let targetBloom = linked ? 0.28 : 0.14;
    if (linked && fluidFlowActivity > 0.01) {
      targetBloom = Math.max(targetBloom, Math.min(0.75, 0.35 + fluidFlowActivity * 0.45));
    }

    if (linked) {
      for (const point of focusPoints) {
        const dist = Math.hypot(point.x - portal.worldX, point.y - portal.worldY);
        if (dist < 110) {
          const proximity = 1 - dist / 110;
          targetBloom = Math.max(targetBloom, 0.28 + proximity * 0.72);
        }
      }
    }

    const lerpRate = targetBloom > portal.bloom ? 7.5 : 3.2;
    portal.bloom += (targetBloom - portal.bloom) * Math.min(1, dtSec * lerpRate);
  }
}
