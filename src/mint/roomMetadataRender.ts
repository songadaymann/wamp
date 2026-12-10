import { assetUrl } from '../assets/assetUrl';
import {
  ROOM_HEIGHT,
  ROOM_PX_HEIGHT,
  ROOM_PX_WIDTH,
  ROOM_WIDTH,
  TILE_SIZE,
  decodeTileDataValue,
  getObjectById,
  getObjectDefaultFrame,
  getObjectDisplayOffset,
  getObjectDisplayScale,
  getObjectFrameSourceRect,
  getPlacedObjectLayer,
  getTilesetByGid,
  type LayerName,
} from '../config';
import { getApiBaseUrl } from '../api/baseUrl';
import { resolveRoomBackground } from '../backgrounds/model';
import {
  parseCustomSpriteObjectId,
  type CustomSpriteDefinition,
} from '../customSprites/model';
import { getCustomRoomTileDefinitionForGid, type CustomRoomTileDefinition } from '../customTiles/model';
import { drawCustomRoomTileToContext } from '../customTiles/draw';
import type { RoomSnapshot } from '../persistence/roomModel';
import { buildRoomSnapshotFromMintedPayload, type WampMintedRoomPayload } from './roomMetadata';
import {
  getRoomMetadataBackgroundLayerLayout,
  getRoomMetadataObjectDrawRect,
} from './roomMetadataRenderLayout';
import { RETRO_COLORS, drawStarfieldToContext, hashStringToSeed } from '../visuals/starfieldCanvas';
import {
  paintTriangleCanvas,
  sampleTilePixelsFromImageSource,
  type TriangleTilePixelSampler,
} from '../visuals/trianglePiecePaint';
import {
  isTrianglePieceObjectId,
  normalizePlacedTriangle,
  triangleBitmapLayout,
} from '../config/trianglePiece';
import type { TriangleTilePaint } from '../config/triangleTileFill';
import { isCustomSpriteBlocked } from '../customSprites/blocklist';

export interface MintedRoomRenderOptions {
  tilePixelSize?: number;
  includeObjects?: boolean;
  includeBackground?: boolean;
  includedLayers?: LayerName[];
  /** Fail instead of publishing an approximate image when room content is unresolved. */
  strictAssets?: boolean;
}

const imageCache = new Map<string, Promise<HTMLImageElement>>();
const customSpriteCanvasCache = new Map<string, HTMLCanvasElement>();
const MAX_TILED_PHOTO_WIDTH = 128;
const MAX_TILED_PHOTO_HEIGHT = 96;

function getBackgroundImageUrl(id: string): string {
  return `${getApiBaseUrl()}/api/background-images/${encodeURIComponent(id)}/image`;
}

export async function renderWampMintedRoomToCanvas(
  payload: WampMintedRoomPayload,
  options: MintedRoomRenderOptions = {}
): Promise<HTMLCanvasElement> {
  return renderRoomSnapshotToCanvas(
    buildRoomSnapshotFromMintedPayload(payload),
    options
  );
}

export async function renderRoomSnapshotToCanvas(
  snapshot: RoomSnapshot,
  options: MintedRoomRenderOptions = {}
): Promise<HTMLCanvasElement> {
  const tilePixelSize = options.tilePixelSize ?? 2;
  const canvas = document.createElement('canvas');
  canvas.width = ROOM_WIDTH * tilePixelSize;
  canvas.height = ROOM_HEIGHT * tilePixelSize;

  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Canvas 2D context was not available.');
  }

  context.clearRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = false;

  await drawRoomSnapshotToContext(context, snapshot, options);
  return canvas;
}

export async function renderRoomSnapshotToPngDataUrl(
  snapshot: RoomSnapshot,
  options: MintedRoomRenderOptions = {}
): Promise<string> {
  const canvas = await renderRoomSnapshotToCanvas(snapshot, options);
  return canvas.toDataURL('image/png');
}

export async function drawRoomSnapshotToContext(
  context: CanvasRenderingContext2D,
  snapshot: RoomSnapshot,
  options: MintedRoomRenderOptions = {}
): Promise<void> {
  const tilePixelSize = options.tilePixelSize ?? 2;
  const width = ROOM_WIDTH * tilePixelSize;
  const height = ROOM_HEIGHT * tilePixelSize;
  const layers = options.includedLayers ?? ['background', 'terrain', 'foreground'];

  if (options.includeBackground !== false) {
    await drawRoomBackground(context, snapshot, width, height, options.strictAssets === true);
  } else {
    context.clearRect(0, 0, width, height);
  }

  await drawRoomTiles(
    context,
    snapshot,
    tilePixelSize,
    layers,
    options.includeObjects !== false,
    options.strictAssets === true
  );
}

async function drawRoomBackground(
  context: CanvasRenderingContext2D,
  snapshot: Pick<RoomSnapshot, 'id' | 'coordinates' | 'background'>,
  width: number,
  height: number,
  strictAssets: boolean
): Promise<void> {
  const resolved = resolveRoomBackground(snapshot.background);
  if (resolved.kind === 'none') {
    drawStarfieldToContext(
      context,
      width,
      height,
      hashStringToSeed(`${snapshot.id}:${snapshot.coordinates.x},${snapshot.coordinates.y}`)
    );
    return;
  }

  if (resolved.kind === 'solid') {
    context.fillStyle = resolved.color;
    context.fillRect(0, 0, width, height);
    return;
  }

  if (resolved.kind === 'custom') {
    context.fillStyle = RETRO_COLORS.background;
    context.fillRect(0, 0, width, height);
    try {
      const image = await loadAssetImage(getBackgroundImageUrl(resolved.id));
      drawCustomBackgroundImage(context, image, resolved.fit, width, height);
    } catch (error) {
      if (strictAssets) {
        throw error;
      }
      console.warn('Failed to load custom room snapshot background.', resolved.id, error);
    }
    return;
  }

  context.fillStyle = resolved.group.bgColor ?? RETRO_COLORS.background;
  context.fillRect(0, 0, width, height);

  for (const layer of resolved.group.layers) {
    const image = await loadAssetImage(layer.path);
    const layout = getRoomMetadataBackgroundLayerLayout(layer, width, height);
    if (!layout.repeat) {
      context.drawImage(image, 0, 0, width, height);
      continue;
    }
    const drawWidth = layout.drawWidth;
    for (let drawX = 0; drawX < width + drawWidth; drawX += drawWidth) {
      context.drawImage(image, drawX, 0, drawWidth, height);
    }
  }
}

function drawCustomBackgroundImage(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  fit: 'stretch' | 'tile' | 'center',
  width: number,
  height: number
): void {
  const sourceWidth = Math.max(1, Math.round(image.naturalWidth || image.width || width));
  const sourceHeight = Math.max(1, Math.round(image.naturalHeight || image.height || height));

  if (fit === 'stretch') {
    context.drawImage(image, 0, 0, width, height);
    return;
  }

  if (fit === 'center') {
    const rect = getCustomBackgroundCenterRect(
      { width: sourceWidth, height: sourceHeight },
      { width: ROOM_PX_WIDTH, height: ROOM_PX_HEIGHT }
    );
    const scaleX = width / ROOM_PX_WIDTH;
    const scaleY = height / ROOM_PX_HEIGHT;
    context.drawImage(
      image,
      rect.x * scaleX,
      rect.y * scaleY,
      Math.max(1, Math.round(rect.width * scaleX)),
      Math.max(1, Math.round(rect.height * scaleY))
    );
    return;
  }

  const scale = getCustomBackgroundTileScale({
    width: sourceWidth,
    height: sourceHeight,
  }) * (width / ROOM_PX_WIDTH);
  const drawWidth = Math.max(1, Math.ceil(sourceWidth * scale));
  const drawHeight = Math.max(1, Math.ceil(sourceHeight * scale));
  for (let drawY = 0; drawY < height + drawHeight; drawY += drawHeight) {
    for (let drawX = 0; drawX < width + drawWidth; drawX += drawWidth) {
      context.drawImage(image, drawX, drawY, drawWidth, drawHeight);
    }
  }
}

function getCustomBackgroundTileScale(size: { width: number; height: number }): number {
  const width = Math.max(1, size.width);
  const height = Math.max(1, size.height);
  return Math.min(1, MAX_TILED_PHOTO_WIDTH / width, MAX_TILED_PHOTO_HEIGHT / height);
}

function getCustomBackgroundCenterRect(
  source: { width: number; height: number },
  target: { width: number; height: number }
): { x: number; y: number; width: number; height: number } {
  const sourceWidth = Math.max(1, Math.round(source.width));
  const sourceHeight = Math.max(1, Math.round(source.height));
  const scale = Math.min(1, target.width / sourceWidth, target.height / sourceHeight);
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  return {
    x: Math.floor((target.width - width) / 2),
    y: Math.floor((target.height - height) / 2),
    width,
    height,
  };
}

async function drawRoomTiles(
  context: CanvasRenderingContext2D,
  snapshot: RoomSnapshot,
  tilePixelSize: number,
  includedLayers: readonly LayerName[],
  includeObjects: boolean,
  strictAssets: boolean
): Promise<void> {
  for (const layerName of includedLayers) {
    for (let y = 0; y < ROOM_HEIGHT; y += 1) {
      for (let x = 0; x < ROOM_WIDTH; x += 1) {
        const tileValue = snapshot.tileData[layerName][y][x];
        const { gid, flipX, flipY } = decodeTileDataValue(tileValue);
        if (gid <= 0) {
          continue;
        }

        const customTile = getCustomRoomTileDefinitionForGid(snapshot, gid);
        if (customTile) {
          drawCustomTileFrame(
            context,
            customTile,
            x * tilePixelSize,
            y * tilePixelSize,
            tilePixelSize,
            tilePixelSize,
            flipX,
            flipY
          );
          continue;
        }

        const tileset = getTilesetByGid(gid);
        if (!tileset) {
          if (strictAssets) {
            throw new Error(`Room ${snapshot.id} references unknown tile gid ${gid}.`);
          }
          continue;
        }

        const localIndex = gid - tileset.firstGid;
        const image = await loadAssetImage(tileset.path);
        const sourceCol = localIndex % tileset.columns;
        const sourceRow = Math.floor(localIndex / tileset.columns);
        drawTileFrame(
          context,
          image,
          sourceCol * TILE_SIZE,
          sourceRow * TILE_SIZE,
          x * tilePixelSize,
          y * tilePixelSize,
          tilePixelSize,
          tilePixelSize,
          flipX,
          flipY
        );
      }
    }

    if (includeObjects) {
      await drawObjectsForLayer(context, snapshot, tilePixelSize, layerName, strictAssets);
    }
  }
}

function drawTileFrame(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  sx: number,
  sy: number,
  dx: number,
  dy: number,
  width: number,
  height: number,
  flipX: boolean,
  flipY: boolean
): void {
  context.save();
  context.translate(dx + (flipX ? width : 0), dy + (flipY ? height : 0));
  context.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  context.drawImage(image, sx, sy, TILE_SIZE, TILE_SIZE, 0, 0, width, height);
  context.restore();
}

function drawCustomTileFrame(
  context: CanvasRenderingContext2D,
  tile: CustomRoomTileDefinition,
  dx: number,
  dy: number,
  width: number,
  height: number,
  flipX: boolean,
  flipY: boolean
): void {
  context.save();
  context.translate(dx + (flipX ? width : 0), dy + (flipY ? height : 0));
  context.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  drawCustomRoomTileToContext(context, tile, 0, 0, Math.min(width, height));
  context.restore();
}

async function drawObjectsForLayer(
  context: CanvasRenderingContext2D,
  snapshot: RoomSnapshot,
  tilePixelSize: number,
  layerName: LayerName,
  strictAssets: boolean
): Promise<void> {
  for (const placedObject of snapshot.placedObjects) {
    if (getPlacedObjectLayer(placedObject) !== layerName) {
      continue;
    }

    if (isTrianglePieceObjectId(placedObject.id)) {
      const geometry = normalizePlacedTriangle(placedObject);
      if (!geometry) continue;
      const canvas = document.createElement('canvas');
      const sampleTile = await createMintTriangleTileSampler(snapshot, geometry.tiles);
      paintTriangleCanvas(
        canvas,
        null,
        geometry.legX,
        geometry.legY,
        geometry.fill,
        geometry.stroke,
        geometry.tiles,
        geometry.strokeOn,
        geometry.backgroundOn,
        sampleTile,
      );
      const layout = triangleBitmapLayout(geometry.legX, geometry.legY);
      const scale = tilePixelSize / TILE_SIZE;
      context.imageSmoothingEnabled = false;
      context.drawImage(
        canvas,
        0,
        0,
        layout.width,
        layout.height,
        Math.round((geometry.anchorX - layout.anchorX) * scale),
        Math.round((geometry.anchorY - layout.anchorY) * scale),
        Math.max(1, Math.round(layout.width * scale)),
        Math.max(1, Math.round(layout.height * scale)),
      );
      continue;
    }

    const objectConfig = getObjectById(placedObject.id);
    if (!objectConfig) {
      const customSprite = getCustomSpriteForObject(snapshot, placedObject.id);
      if (customSprite) {
        drawCustomSpriteObject(context, customSprite, placedObject, tilePixelSize);
      } else if (strictAssets && !isBlockedCustomSpriteObject(snapshot, placedObject.id)) {
        throw new Error(`Room ${snapshot.id} references unknown object ${placedObject.id}.`);
      }
      continue;
    }

    const image = await loadAssetImage(objectConfig.path);
    const frame = getObjectDefaultFrame(objectConfig);
    const { sx, sy, sw, sh } = getObjectFrameSourceRect(
      objectConfig,
      frame,
      image.width || objectConfig.frameWidth
    );
    const { x: destX, y: destY, width: destWidth, height: destHeight } =
      getRoomMetadataObjectDrawRect(
        {
          frameWidth: objectConfig.frameWidth,
          frameHeight: objectConfig.frameHeight,
          displayScale: getObjectDisplayScale(objectConfig),
          displayOffset: getObjectDisplayOffset(objectConfig),
        },
        placedObject,
        tilePixelSize,
      );
    const shouldFlipX =
      Boolean(objectConfig.facingDirection) &&
      Boolean(placedObject.facing) &&
      objectConfig.facingDirection !== placedObject.facing;

    context.save();
    context.translate(destX + (shouldFlipX ? destWidth : 0), destY);
    context.scale(shouldFlipX ? -1 : 1, 1);
    context.drawImage(image, sx, sy, sw, sh, 0, 0, destWidth, destHeight);
    context.restore();
  }
}

function getCustomSpriteForObject(
  snapshot: Pick<RoomSnapshot, 'customSprites'>,
  objectId: string
): CustomSpriteDefinition | null {
  const spriteId = parseCustomSpriteObjectId(objectId);
  if (!spriteId || !Array.isArray(snapshot.customSprites)) {
    return null;
  }

  return snapshot.customSprites.find(
    (sprite) => sprite.id === spriteId && sprite.status !== 'blocked' && !isCustomSpriteBlocked(sprite.id)
  ) ?? null;
}

/**
 * A sprite the room embeds but an admin blocked is left out, not an unknown object: the map-tile
 * Worker marks blocked sprites before drawing in strict mode (F189), so throwing kept those tiles
 * from ever being redrawn.
 */
function isBlockedCustomSpriteObject(snapshot: Pick<RoomSnapshot, 'customSprites'>, objectId: string): boolean {
  const spriteId = parseCustomSpriteObjectId(objectId);
  return Boolean(spriteId) && (snapshot.customSprites ?? []).some(
    (sprite) => sprite.id === spriteId && (sprite.status === 'blocked' || isCustomSpriteBlocked(sprite.id)),
  );
}

function drawCustomSpriteObject(
  context: CanvasRenderingContext2D,
  sprite: CustomSpriteDefinition,
  placedObject: { x: number; y: number },
  tilePixelSize: number
): void {
  const sourceCanvas = getCustomSpriteCanvas(sprite);
  const scale = tilePixelSize / TILE_SIZE;
  const destX = Math.round((placedObject.x - sprite.size / 2) * scale);
  const destY = Math.round((placedObject.y - sprite.size / 2) * scale);
  const destSize = Math.max(1, Math.round(sprite.size * scale));
  context.drawImage(sourceCanvas, 0, 0, sprite.size, sprite.size, destX, destY, destSize, destSize);
}

function getCustomSpriteCanvas(sprite: CustomSpriteDefinition): HTMLCanvasElement {
  const cacheKey = `${sprite.id}:${sprite.size}:${sprite.updatedAt}`;
  const cached = customSpriteCanvasCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const canvas = document.createElement('canvas');
  canvas.width = sprite.size;
  canvas.height = sprite.size;
  const context = canvas.getContext('2d');
  if (context) {
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, sprite.size, sprite.size);
    for (let index = 0; index < sprite.pixels.length; index += 1) {
      const color = sprite.pixels[index];
      if (!color || !/^#[0-9a-f]{6}$/i.test(color)) {
        continue;
      }
      context.fillStyle = color;
      context.fillRect(index % sprite.size, Math.floor(index / sprite.size), 1, 1);
    }
  }
  customSpriteCanvasCache.set(cacheKey, canvas);
  return canvas;
}

async function createMintTriangleTileSampler(
  room: RoomSnapshot,
  tiles: TriangleTilePaint,
): Promise<TriangleTilePixelSampler | null> {
  if (!tiles.fill || tiles.gids.length === 0) return null;
  const uniqueGids = [...new Set(tiles.gids)];
  const frames = new Map<number, CanvasImageSource>();
  for (const gid of uniqueGids) {
    const customTile = getCustomRoomTileDefinitionForGid(room, gid);
    if (customTile) {
      const customCanvas = document.createElement('canvas');
      customCanvas.width = TILE_SIZE;
      customCanvas.height = TILE_SIZE;
      const customContext = customCanvas.getContext('2d');
      if (!customContext) continue;
      drawCustomRoomTileToContext(customContext, customTile, 0, 0, TILE_SIZE);
      frames.set(gid, customCanvas);
      continue;
    }
    const tileset = getTilesetByGid(gid);
    if (!tileset) continue;
    try {
      frames.set(gid, await loadAssetImage(tileset.path));
    } catch {
      // Soft-fail: solid fill remains if a tileset image cannot be loaded.
    }
  }
  if (frames.size === 0) return null;
  const cache = new Map<string, Uint8ClampedArray | null>();
  const customGids = new Set(
    uniqueGids.filter((gid) => getCustomRoomTileDefinitionForGid(room, gid) !== null),
  );
  return (gid, flipX, flipY) => {
    const cacheKey = `${gid}:${flipX ? 1 : 0}:${flipY ? 1 : 0}`;
    if (cache.has(cacheKey)) return cache.get(cacheKey) ?? null;
    const frame = frames.get(gid);
    let pixels: Uint8ClampedArray | null = null;
    if (frame && customGids.has(gid)) {
      pixels = sampleTilePixelsFromImageSource(frame, 0, 0, flipX, flipY);
    } else if (frame) {
      const tileset = getTilesetByGid(gid);
      if (tileset) {
        const localIndex = gid - tileset.firstGid;
        pixels = sampleTilePixelsFromImageSource(
          frame,
          (localIndex % tileset.columns) * TILE_SIZE,
          Math.floor(localIndex / tileset.columns) * TILE_SIZE,
          flipX,
          flipY,
        );
      }
    }
    cache.set(cacheKey, pixels);
    return pixels;
  };
}

function loadAssetImage(assetPath: string): Promise<HTMLImageElement> {
  const normalizedPath = /^https?:\/\//i.test(assetPath)
    ? assetPath
    : assetPath.startsWith('/')
      ? assetPath
      : `/${assetPath}`;
  let pending = imageCache.get(normalizedPath);
  if (pending) {
    return pending;
  }

  pending = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => {
      imageCache.delete(normalizedPath);
      reject(new Error(`Failed to load asset ${normalizedPath}.`));
    };
    image.src = assetUrl(normalizedPath);
  });
  imageCache.set(normalizedPath, pending);
  return pending;
}
