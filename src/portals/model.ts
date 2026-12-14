export type PortalColor = 'blue' | 'orange';

/** Outward unit direction pointing from a Portal Wall into open air. */
export type PortalNormal = 'up' | 'down' | 'left' | 'right';

export type SurfaceCellKind = 'empty' | 'solid' | 'portal_wall' | 'mirror' | 'fizzler';

export interface PortalTileCoord {
  tx: number;
  ty: number;
}

export interface SpatialPortal {
  color: PortalColor;
  /** First Portal Wall tile along the tangent span. */
  anchorTx: number;
  anchorTy: number;
  normal: PortalNormal;
  /** Number of tiles the portal mouth spans (default 2 = 32px). */
  spanTiles: number;
  /** World-space center of the portal mouth lying flush on the exposed wall surface. */
  worldX: number;
  worldY: number;
  /** World-space width along the tangent axis in pixels. */
  mouthLengthPx: number;
  /** Solid Portal Wall tiles behind the mouth whose collision is carved when paired. */
  carvedTiles: PortalTileCoord[];
  /** Open air tiles immediately in front of the mouth. */
  frontTiles: PortalTileCoord[];
  /** Visual open pop-in progress (0..1). */
  openProgress: number;
  /** Dynamic living-window bloom factor (0..1); swells as actors/fluids approach. */
  bloom: number;
  /** Optional builder-placed pre-opened portal flag. */
  preOpened?: boolean;
}

export interface PortalPairState {
  blue: SpatialPortal | null;
  orange: SpatialPortal | null;
}

export interface PortalTileGrid {
  readonly width: number;
  readonly height: number;
  readonly tileSize: number;
  getCell(tx: number, ty: number): SurfaceCellKind;
}

interface PortalObstacleRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface PortalTriangleObstacle {
  anchorX: number;
  anchorY: number;
  legX: number;
  legY: number;
}

export interface PortalShotObstacles {
  solidRects?: readonly PortalObstacleRect[];
  triangles?: readonly PortalTriangleObstacle[];
}

export interface PortalShotResult {
  hit: boolean;
  outcome: 'placed' | 'blocked' | 'fizzled' | 'no_fit' | 'miss';
  hitX: number;
  hitY: number;
  normal: PortalNormal | null;
  portal: SpatialPortal | null;
  /** Full polyline from shot origin through any mirror bounces to final impact point. */
  path: PortalVector2[];
  /** Number of specular reflections off Mirror Wall tiles. */
  bounces: number;
}

export interface PortalEntityBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PortalVector2 {
  x: number;
  y: number;
}

export interface PortalGhostTransform {
  entryColor: PortalColor;
  exitColor: PortalColor;
  x: number;
  y: number;
  rotationDeltaRad: number;
}

export interface PortalCrossingResult {
  crossed: boolean;
  entry: SpatialPortal;
  exit: SpatialPortal;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotationDeltaRad: number;
}

export const DEFAULT_PORTAL_SPAN_TILES = 2;

export function getOppositePortalColor(color: PortalColor): PortalColor {
  return color === 'blue' ? 'orange' : 'blue';
}

export function getNormalVector(normal: PortalNormal): PortalVector2 {
  switch (normal) {
    case 'up':
      return { x: 0, y: -1 };
    case 'down':
      return { x: 0, y: 1 };
    case 'left':
      return { x: -1, y: 0 };
    case 'right':
      return { x: 1, y: 0 };
  }
}

/**
 * Tangent vector pointing 90 degrees CCW from the outward normal (in Y-down screen coordinates).
 * For up (0,-1) -> right (1,0); down (0,1) -> left (-1,0);
 * left (-1,0) -> up (0,-1); right (1,0) -> down (0,1).
 */
export function getTangentVector(normal: PortalNormal): PortalVector2 {
  const n = getNormalVector(normal);
  return { x: -n.y, y: n.x };
}

export function getNormalAngleRad(normal: PortalNormal): number {
  switch (normal) {
    case 'right':
      return 0;
    case 'down':
      return Math.PI / 2;
    case 'left':
      return Math.PI;
    case 'up':
      return -Math.PI / 2;
  }
}

export function createEmptyPortalPair(): PortalPairState {
  return { blue: null, orange: null };
}

export function isPortalPairLinked(pair: PortalPairState): boolean {
  return pair.blue !== null && pair.orange !== null;
}
