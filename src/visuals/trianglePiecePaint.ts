import type Phaser from 'phaser';
import { TILE_SIZE } from '../config/room';
import { getTilesetByGid } from '../config/tilesets';
import {
  triangleCellFlip,
  trianglePixelLayer,
  triangleTilePoolIndex,
  type TriangleTilePaint,
} from '../config/triangleTileFill';
import {
  hexToRgb,
  triangleBitmapLayout,
  triangleTextureKey,
  triangleVertices,
  type TriangleGeometry,
} from '../config/trianglePiece';

type TrianglePaintSource = Pick<TriangleGeometry, 'legX' | 'legY' | 'fill' | 'stroke' | 'tiles' | 'strokeOn' | 'backgroundOn'>;

/** Returns one TILE_SIZE×TILE_SIZE RGBA buffer for a flipped tile frame, or null if unavailable. */
export type TriangleTilePixelSampler = (
  gid: number,
  flipX: boolean,
  flipY: boolean,
) => Uint8ClampedArray | null;

const CUSTOM_ROOM_TILE_FIRST_GID = 10_000;
const MAX_TRIANGLE_TEXTURES = 96;

let sharedTileScratchCanvas: HTMLCanvasElement | null = null;
let sharedTileScratchContext: CanvasRenderingContext2D | null = null;

const tilePixelsByTextureManager = new WeakMap<
  Phaser.Textures.TextureManager,
  Map<number, Uint8ClampedArray>
>();
const triangleLruByTextureManager = new WeakMap<
  Phaser.Textures.TextureManager,
  Map<string, number>
>();

function getTileScratchContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!sharedTileScratchCanvas) {
    sharedTileScratchCanvas = document.createElement('canvas');
    sharedTileScratchCanvas.width = TILE_SIZE;
    sharedTileScratchCanvas.height = TILE_SIZE;
    sharedTileScratchContext = sharedTileScratchCanvas.getContext('2d', { willReadFrequently: true });
  }
  return sharedTileScratchContext;
}

export function sampleTilePixelsFromImageSource(
  source: CanvasImageSource,
  sx: number,
  sy: number,
  flipX: boolean,
  flipY: boolean,
): Uint8ClampedArray | null {
  const tileContext = getTileScratchContext();
  if (!tileContext) return null;
  tileContext.setTransform(1, 0, 0, 1, 0, 0);
  tileContext.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
  tileContext.imageSmoothingEnabled = false;
  tileContext.translate(flipX ? TILE_SIZE : 0, flipY ? TILE_SIZE : 0);
  tileContext.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  tileContext.drawImage(source, sx, sy, TILE_SIZE, TILE_SIZE, 0, 0, TILE_SIZE, TILE_SIZE);
  return tileContext.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
}

function getTilePixelCache(textures: Phaser.Textures.TextureManager): Map<number, Uint8ClampedArray> {
  let cache = tilePixelsByTextureManager.get(textures);
  if (!cache) {
    cache = new Map();
    tilePixelsByTextureManager.set(textures, cache);
  }
  return cache;
}

function sceneTilePixels(
  scene: Phaser.Scene,
  cache: Map<number, Uint8ClampedArray>,
  localCache: Map<number, Uint8ClampedArray>,
  gid: number,
  flipX: boolean,
  flipY: boolean,
): Uint8ClampedArray | null {
  const cacheable = gid < CUSTOM_ROOM_TILE_FIRST_GID;
  const cacheKey = (gid << 2) | (flipX ? 2 : 0) | (flipY ? 1 : 0);
  const targetCache = cacheable ? cache : localCache;
  const cached = targetCache.get(cacheKey);
  if (cached) return cached;
  const tileset = getTilesetByGid(gid);
  if (!tileset || !scene.textures.exists(tileset.key)) {
    return null;
  }
  const source = scene.textures.get(tileset.key).getSourceImage() as CanvasImageSource | null;
  if (!source) return null;
  const localIndex = gid - tileset.firstGid;
  const col = localIndex % tileset.columns;
  const row = Math.floor(localIndex / tileset.columns);
  const pixels = sampleTilePixelsFromImageSource(
    source,
    col * TILE_SIZE,
    row * TILE_SIZE,
    flipX,
    flipY,
  );
  if (pixels) {
    targetCache.set(cacheKey, pixels);
  }
  return pixels;
}

function createSceneTriangleTileSampler(scene: Phaser.Scene): TriangleTilePixelSampler {
  const cache = getTilePixelCache(scene.textures);
  const localCache = new Map<number, Uint8ClampedArray>();
  return (gid, flipX, flipY) => sceneTilePixels(scene, cache, localCache, gid, flipX, flipY);
}

/** True when every triangle fill gid has a resident Phaser tileset texture. */
function triangleTileSourcesReady(scene: Phaser.Scene, gids: readonly number[]): boolean {
  for (const gid of gids) {
    const tileset = getTilesetByGid(gid);
    if (!tileset || !scene.textures.exists(tileset.key)) return false;
  }
  return gids.length > 0;
}

function pointInTriangleXY(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): boolean {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

export function paintTriangleCanvas(
  canvas: HTMLCanvasElement,
  scene: Phaser.Scene | null,
  legX: number,
  legY: number,
  fill: string,
  stroke: string,
  tiles: TriangleTilePaint | null,
  strokeOn: boolean,
  backgroundOn: boolean,
  sampleTile: TriangleTilePixelSampler | null = null,
): void {
  const layout = triangleBitmapLayout(legX, legY);
  canvas.width = layout.width;
  canvas.height = layout.height;
  const context = canvas.getContext('2d');
  if (!context) return;
  const image = context.createImageData(layout.width, layout.height);
  const data = image.data;
  const verts = triangleVertices(layout.anchorX, layout.anchorY, legX, legY);
  const ax = verts.rightAngle.x;
  const ay = verts.rightAngle.y;
  const bx = verts.horizontal.x;
  const by = verts.horizontal.y;
  const cx = verts.vertical.x;
  const cy = verts.vertical.y;
  const fillRgb = hexToRgb(fill);
  const strokeRgb = hexToRgb(stroke);
  const fillR = fillRgb.r;
  const fillG = fillRgb.g;
  const fillB = fillRgb.b;
  const strokeR = strokeRgb.r;
  const strokeG = strokeRgb.g;
  const strokeB = strokeRgb.b;
  const sceneSampler = sampleTile ?? (scene ? createSceneTriangleTileSampler(scene) : null);
  const tileFill = Boolean(tiles?.fill && tiles.gids.length > 0 && sceneSampler);
  const width = layout.width;
  const height = layout.height;
  const anchorX = layout.anchorX;
  const anchorY = layout.anchorY;

  for (let y = 0; y < height; y += 1) {
    const py = y + 0.5;
    const relY = py - anchorY;
    const cellY = Math.floor(relY / TILE_SIZE);
    const localY = Math.floor(relY) - cellY * TILE_SIZE;
    const sampleY = ((localY % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
    const sampleRowOffset = sampleY * TILE_SIZE;
    const rowOffset = y * width;

    let cachedCellX = Number.NaN;
    let cachedTilePixels: Uint8ClampedArray | null = null;

    for (let x = 0; x < width; x += 1) {
      const px = x + 0.5;
      if (!pointInTriangleXY(px, py, ax, ay, bx, by, cx, cy)) continue;

      let tileAlpha: number | null = null;
      let sampleR = 0;
      let sampleG = 0;
      let sampleB = 0;
      let sampleA = 0;
      let hasSample = false;

      if (tileFill && tiles && sceneSampler) {
        const relX = px - anchorX;
        const cellX = Math.floor(relX / TILE_SIZE);
        if (cellX !== cachedCellX) {
          cachedCellX = cellX;
          const poolIndex = triangleTilePoolIndex(
            tiles.mode,
            cellX,
            cellY,
            legX,
            legY,
            tiles.gids.length,
            tiles.instanceKey,
            tiles.slopeOnly,
          );
          const gid = tiles.gids[poolIndex];
          const flipX = triangleCellFlip(tiles.flipX, tiles.instanceKey, 'x', cellX, cellY);
          const flipY = triangleCellFlip(tiles.flipY, tiles.instanceKey, 'y', cellX, cellY);
          cachedTilePixels = sceneSampler(gid, flipX, flipY);
        }
        if (cachedTilePixels) {
          const localX = Math.floor(relX) - cellX * TILE_SIZE;
          const sampleX = ((localX % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
          const sampleOffset = (sampleRowOffset + sampleX) * 4;
          sampleR = cachedTilePixels[sampleOffset];
          sampleG = cachedTilePixels[sampleOffset + 1];
          sampleB = cachedTilePixels[sampleOffset + 2];
          sampleA = cachedTilePixels[sampleOffset + 3];
          tileAlpha = sampleA;
          hasSample = true;
        }
      }

      const onStroke = strokeOn && (
        !pointInTriangleXY(px - 1, py, ax, ay, bx, by, cx, cy)
        || !pointInTriangleXY(px + 1, py, ax, ay, bx, by, cx, cy)
        || !pointInTriangleXY(px, py - 1, ax, ay, bx, by, cx, cy)
        || !pointInTriangleXY(px, py + 1, ax, ay, bx, by, cx, cy)
      );
      const layer = trianglePixelLayer(onStroke ? 0 : Number.POSITIVE_INFINITY, tileFill ? tileAlpha : null);
      if (layer === 'background' && !backgroundOn) continue;

      const offset = (rowOffset + x) * 4;
      if (layer === 'stroke') {
        data[offset] = strokeR;
        data[offset + 1] = strokeG;
        data[offset + 2] = strokeB;
        data[offset + 3] = 255;
      } else if (layer === 'tile' && hasSample) {
        if (!backgroundOn) {
          data[offset] = sampleR;
          data[offset + 1] = sampleG;
          data[offset + 2] = sampleB;
          data[offset + 3] = sampleA;
        } else {
          const alpha = sampleA / 255;
          const invAlpha = 1 - alpha;
          data[offset] = Math.round(sampleR * alpha + fillR * invAlpha);
          data[offset + 1] = Math.round(sampleG * alpha + fillG * invAlpha);
          data[offset + 2] = Math.round(sampleB * alpha + fillB * invAlpha);
          data[offset + 3] = 255;
        }
      } else {
        data[offset] = fillR;
        data[offset + 1] = fillG;
        data[offset + 2] = fillB;
        data[offset + 3] = 255;
      }
    }
  }
  context.putImageData(image, 0, 0);
}

function collectReferencedTriangleKeys(scene: Phaser.Scene): Set<string> {
  const referenced = new Set<string>();
  const scenes = scene.game?.scene?.scenes ?? [scene];
  const visitList = (list: readonly unknown[] | undefined) => {
    if (!list) return;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as { texture?: { key?: string }; list?: readonly unknown[] };
      const key = obj.texture?.key;
      if (typeof key === 'string' && key.startsWith('triangle-piece:')) {
        referenced.add(key);
      }
      if (Array.isArray(obj.list)) {
        visitList(obj.list);
      }
    }
  };
  for (const candidate of scenes) {
    visitList(candidate?.children?.list);
  }
  return referenced;
}

function touchTriangleTextureLru(scene: Phaser.Scene, key: string, inserted: boolean): void {
  const textures = scene.textures;
  let lru = triangleLruByTextureManager.get(textures);
  if (!lru) {
    lru = new Map();
    triangleLruByTextureManager.set(textures, lru);
  }
  lru.delete(key);
  lru.set(key, 1);
  if (!inserted || lru.size <= MAX_TRIANGLE_TEXTURES) return;
  if (typeof textures.remove !== 'function') return;

  const referenced = collectReferencedTriangleKeys(scene);
  referenced.add(key);
  for (const oldKey of lru.keys()) {
    if (lru.size <= MAX_TRIANGLE_TEXTURES) break;
    if (referenced.has(oldKey)) continue;
    lru.delete(oldKey);
    if (textures.exists(oldKey)) {
      textures.remove(oldKey);
    }
  }
}

export function ensureTriangleTexture(
  scene: Phaser.Scene,
  legX: number,
  legY: number,
  fill: string,
  stroke: string,
  tiles: TriangleTilePaint | null,
  strokeOn = true,
  backgroundOn = true,
): string {
  const needsTiles = Boolean(tiles?.fill && tiles.gids.length > 0);
  const tilesReady = !needsTiles || triangleTileSourcesReady(scene, tiles!.gids);
  const baseKey = triangleTextureKey(legX, legY, fill, stroke, tiles, strokeOn, backgroundOn);
  // Avoid permanently caching a solid fallback under the tiled key when tilesets are not ready yet.
  const key = tilesReady ? baseKey : `${baseKey}:pending`;
  if (scene.textures.exists(key)) {
    touchTriangleTextureLru(scene, key, false);
    return key;
  }
  const canvas = document.createElement('canvas');
  paintTriangleCanvas(canvas, scene, legX, legY, fill, stroke, tiles, strokeOn, backgroundOn);
  // Plain static image texture (F304) avoids CanvasTexture's blocking ImageData readback & extra copy,
  // while keeping this file free of runtime Phaser imports for Node mint tests.
  const texture = typeof scene.textures.addImage === 'function'
    ? scene.textures.addImage(key, canvas as unknown as HTMLImageElement)
    : scene.textures.addCanvas(key, canvas);
  // Phaser.Textures.FilterMode.NEAREST === 1 — avoid a runtime Phaser import (Node mint tests).
  texture?.setFilter(1);
  touchTriangleTextureLru(scene, key, true);
  return key;
}

/** Draw a painted ramp into a room snapshot / preview canvas. */
export function drawTrianglePieceToContext(
  scene: Phaser.Scene,
  context: CanvasRenderingContext2D,
  geometry: TrianglePaintSource & { anchorX: number; anchorY: number },
  scale: number,
  offsetX = 0,
  offsetY = 0,
): void {
  const key = ensureTriangleTexture(
    scene,
    geometry.legX,
    geometry.legY,
    geometry.fill,
    geometry.stroke,
    geometry.tiles,
    geometry.strokeOn,
    geometry.backgroundOn,
  );
  const source = scene.textures.get(key).getSourceImage() as CanvasImageSource | null;
  if (!source) return;
  const layout = triangleBitmapLayout(geometry.legX, geometry.legY);
  const destX = offsetX + Math.round((geometry.anchorX - layout.anchorX) * scale);
  const destY = offsetY + Math.round((geometry.anchorY - layout.anchorY) * scale);
  const destWidth = Math.max(1, Math.round(layout.width * scale));
  const destHeight = Math.max(1, Math.round(layout.height * scale));
  context.imageSmoothingEnabled = false;
  context.drawImage(source, 0, 0, layout.width, layout.height, destX, destY, destWidth, destHeight);
}
