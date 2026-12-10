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
  pointInTriangle,
  triangleBitmapLayout,
  trianglePixelIsStroke,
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

export function sampleTilePixelsFromImageSource(
  source: CanvasImageSource,
  sx: number,
  sy: number,
  flipX: boolean,
  flipY: boolean,
): Uint8ClampedArray | null {
  if (typeof document === 'undefined') return null;
  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = TILE_SIZE;
  tileCanvas.height = TILE_SIZE;
  const tileContext = tileCanvas.getContext('2d', { willReadFrequently: true });
  if (!tileContext) return null;
  tileContext.imageSmoothingEnabled = false;
  tileContext.translate(flipX ? TILE_SIZE : 0, flipY ? TILE_SIZE : 0);
  tileContext.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  tileContext.drawImage(source, sx, sy, TILE_SIZE, TILE_SIZE, 0, 0, TILE_SIZE, TILE_SIZE);
  return tileContext.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
}

function sceneTilePixels(
  scene: Phaser.Scene,
  cache: Map<string, Uint8ClampedArray | null>,
  gid: number,
  flipX: boolean,
  flipY: boolean,
): Uint8ClampedArray | null {
  const cacheKey = `${gid}:${flipX ? 1 : 0}:${flipY ? 1 : 0}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey) ?? null;
  const tileset = getTilesetByGid(gid);
  let pixels: Uint8ClampedArray | null = null;
  if (tileset && scene.textures.exists(tileset.key)) {
    const source = scene.textures.get(tileset.key).getSourceImage() as CanvasImageSource | null;
    if (source) {
      const localIndex = gid - tileset.firstGid;
      const col = localIndex % tileset.columns;
      const row = Math.floor(localIndex / tileset.columns);
      pixels = sampleTilePixelsFromImageSource(
        source,
        col * TILE_SIZE,
        row * TILE_SIZE,
        flipX,
        flipY,
      );
    }
  }
  cache.set(cacheKey, pixels);
  return pixels;
}

function createSceneTriangleTileSampler(scene: Phaser.Scene): TriangleTilePixelSampler {
  const cache = new Map<string, Uint8ClampedArray | null>();
  return (gid, flipX, flipY) => sceneTilePixels(scene, cache, gid, flipX, flipY);
}

/** True when every triangle fill gid has a resident Phaser tileset texture. */
function triangleTileSourcesReady(scene: Phaser.Scene, gids: readonly number[]): boolean {
  for (const gid of gids) {
    const tileset = getTilesetByGid(gid);
    if (!tileset || !scene.textures.exists(tileset.key)) return false;
  }
  return gids.length > 0;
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
  const verts = triangleVertices(layout.anchorX, layout.anchorY, legX, legY);
  const fillRgb = hexToRgb(fill);
  const strokeRgb = hexToRgb(stroke);
  const points = [verts.rightAngle, verts.horizontal, verts.vertical];
  const contains = (point: { x: number; y: number }) => pointInTriangle(point, points[0], points[1], points[2]);
  const sceneSampler = sampleTile ?? (scene ? createSceneTriangleTileSampler(scene) : null);
  const tileFill = Boolean(tiles?.fill && tiles.gids.length > 0 && sceneSampler);
  for (let y = 0; y < layout.height; y += 1) {
    for (let x = 0; x < layout.width; x += 1) {
      const point = { x: x + 0.5, y: y + 0.5 };
      if (!contains(point)) continue;
      const cellX = Math.floor((point.x - layout.anchorX) / TILE_SIZE);
      const cellY = Math.floor((point.y - layout.anchorY) / TILE_SIZE);
      let tileAlpha: number | null = null;
      let sample: { r: number; g: number; b: number; a: number } | null = null;
      if (tileFill && tiles && sceneSampler) {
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
        const pixels = sceneSampler(gid, flipX, flipY);
        if (pixels) {
          const localX = Math.floor(point.x - layout.anchorX) - cellX * TILE_SIZE;
          const localY = Math.floor(point.y - layout.anchorY) - cellY * TILE_SIZE;
          const sampleX = ((localX % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
          const sampleY = ((localY % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
          const sampleOffset = (sampleY * TILE_SIZE + sampleX) * 4;
          sample = {
            r: pixels[sampleOffset],
            g: pixels[sampleOffset + 1],
            b: pixels[sampleOffset + 2],
            a: pixels[sampleOffset + 3],
          };
          tileAlpha = sample.a;
        }
      }
      const onStroke = strokeOn && trianglePixelIsStroke(x, y, contains);
      const layer = trianglePixelLayer(onStroke ? 0 : Number.POSITIVE_INFINITY, tileFill ? tileAlpha : null);
      if (layer === 'background' && !backgroundOn) continue;
      const flatTile = layer === 'tile' && sample && !backgroundOn;
      const color = layer === 'stroke'
        ? strokeRgb
        : layer === 'tile' && sample
          ? flatTile
            ? { r: sample.r, g: sample.g, b: sample.b }
            : {
                r: Math.round(sample.r * (sample.a / 255) + fillRgb.r * (1 - sample.a / 255)),
                g: Math.round(sample.g * (sample.a / 255) + fillRgb.g * (1 - sample.a / 255)),
                b: Math.round(sample.b * (sample.a / 255) + fillRgb.b * (1 - sample.a / 255)),
              }
          : fillRgb;
      const offset = (y * layout.width + x) * 4;
      image.data[offset] = color.r;
      image.data[offset + 1] = color.g;
      image.data[offset + 2] = color.b;
      image.data[offset + 3] = flatTile && sample ? sample.a : 255;
    }
  }
  context.putImageData(image, 0, 0);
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
  if (scene.textures.exists(key)) return key;
  const canvas = document.createElement('canvas');
  paintTriangleCanvas(canvas, scene, legX, legY, fill, stroke, tiles, strokeOn, backgroundOn);
  const texture = scene.textures.addCanvas(key, canvas);
  // Phaser.Textures.FilterMode.NEAREST — avoid a runtime Phaser import (Node mint tests).
  texture?.setFilter(0);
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
