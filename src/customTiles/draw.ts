import { TILE_SIZE } from '../config/room';
import {
  CUSTOM_ROOM_TILE_ATLAS_COLUMNS,
  CUSTOM_ROOM_TILE_MAX_TILES,
  normalizeCustomRoomTileDefinitions,
  type CustomRoomTileDefinition,
} from './model';
import {
  BLOCKED_ART_COLOR,
  getBlockedCustomSpritesGeneration,
  isCustomSpriteBlocked,
} from '../customSprites/blocklist';

type RgbaTuple = readonly [number, number, number, number];

const hexColorCache = new Map<string, RgbaTuple | null>();

const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function parseHexRgba(color: string): RgbaTuple | null {
  const cached = hexColorCache.get(color);
  if (cached !== undefined) return cached;

  const trimmed = color.trim();
  let parsed: RgbaTuple | null = null;
  if (HEX_COLOR_PATTERN.test(trimmed)) {
    const hex = trimmed.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = Number.parseInt(hex[0] + hex[0], 16);
      const g = Number.parseInt(hex[1] + hex[1], 16);
      const b = Number.parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? Number.parseInt(hex[3] + hex[3], 16) : 255;
      parsed = [r, g, b, a];
    } else {
      const r = Number.parseInt(hex.slice(0, 2), 16);
      const g = Number.parseInt(hex.slice(2, 4), 16);
      const b = Number.parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) : 255;
      parsed = [r, g, b, a];
    }
  }
  hexColorCache.set(color, parsed);
  return parsed;
}

const BLOCKED_ART_RGBA: RgbaTuple = parseHexRgba(BLOCKED_ART_COLOR) ?? [111, 106, 99, 255];

export function drawCustomRoomTileToContext(
  context: CanvasRenderingContext2D,
  tile: CustomRoomTileDefinition,
  dx: number,
  dy: number,
  size: number,
): void {
  const cellSize = size / TILE_SIZE;
  if (isCustomSpriteBlocked(tile.sourceSpriteId)) {
    context.fillStyle = BLOCKED_ART_COLOR;
    context.fillRect(dx, dy, Math.ceil(size), Math.ceil(size));
    return;
  }
  for (let index = 0; index < tile.pixels.length; index += 1) {
    const color = tile.pixels[index];
    if (!color) {
      continue;
    }
    const x = index % TILE_SIZE;
    const y = Math.floor(index / TILE_SIZE);
    context.fillStyle = color;
    context.fillRect(
      dx + x * cellSize,
      dy + y * cellSize,
      Math.ceil(cellSize),
      Math.ceil(cellSize),
    );
  }
}

function writeTilePixelsToBuffer(
  data: Uint8ClampedArray,
  bufferWidth: number,
  tile: CustomRoomTileDefinition,
  originX: number,
  originY: number,
): boolean {
  if (isCustomSpriteBlocked(tile.sourceSpriteId)) {
    const [r, g, b, a] = BLOCKED_ART_RGBA;
    for (let y = 0; y < TILE_SIZE; y += 1) {
      const rowOffset = (originY + y) * bufferWidth + originX;
      for (let x = 0; x < TILE_SIZE; x += 1) {
        const offset = (rowOffset + x) * 4;
        data[offset] = r;
        data[offset + 1] = g;
        data[offset + 2] = b;
        data[offset + 3] = a;
      }
    }
    return true;
  }

  for (let index = 0; index < tile.pixels.length; index += 1) {
    const color = tile.pixels[index];
    if (!color) continue;
    const rgba = parseHexRgba(color);
    if (!rgba) return false;
    const x = index % TILE_SIZE;
    const y = Math.floor(index / TILE_SIZE);
    const offset = ((originY + y) * bufferWidth + originX + x) * 4;
    data[offset] = rgba[0];
    data[offset + 1] = rgba[1];
    data[offset + 2] = rgba[2];
    data[offset + 3] = rgba[3];
  }
  return true;
}

/**
 * Paints a range of custom tiles into an atlas canvas via ImageData/putImageData (F303).
 * Returns false if the context lacks ImageData support (e.g., headless software test mocks)
 * so callers can fall back to fillRect drawing.
 */
export function drawCustomRoomTileRangeToImageData(
  context: CanvasRenderingContext2D,
  tiles: readonly CustomRoomTileDefinition[],
  startIndex: number,
  endIndex: number,
): boolean {
  if (typeof context.createImageData !== 'function' || typeof context.putImageData !== 'function') {
    return false;
  }
  const firstIndex = Math.max(0, Math.floor(startIndex));
  const lastIndex = Math.min(
    tiles.length,
    CUSTOM_ROOM_TILE_MAX_TILES,
    Math.max(firstIndex, Math.floor(endIndex)),
  );
  if (firstIndex >= lastIndex) return true;

  const rowAligned = (firstIndex % CUSTOM_ROOM_TILE_ATLAS_COLUMNS === 0)
    && (lastIndex % CUSTOM_ROOM_TILE_ATLAS_COLUMNS === 0 || lastIndex === tiles.length);

  if (rowAligned) {
    const firstRow = Math.floor(firstIndex / CUSTOM_ROOM_TILE_ATLAS_COLUMNS);
    const lastRow = Math.floor((lastIndex - 1) / CUSTOM_ROOM_TILE_ATLAS_COLUMNS);
    const bandWidth = CUSTOM_ROOM_TILE_ATLAS_COLUMNS * TILE_SIZE;
    const bandHeight = (lastRow - firstRow + 1) * TILE_SIZE;
    const imageData = context.createImageData(bandWidth, bandHeight);
    const { data } = imageData;
    for (let index = firstIndex; index < lastIndex; index += 1) {
      const col = index % CUSTOM_ROOM_TILE_ATLAS_COLUMNS;
      const row = Math.floor(index / CUSTOM_ROOM_TILE_ATLAS_COLUMNS) - firstRow;
      if (!writeTilePixelsToBuffer(data, bandWidth, tiles[index], col * TILE_SIZE, row * TILE_SIZE)) {
        return false;
      }
    }
    context.putImageData(imageData, 0, firstRow * TILE_SIZE);
    return true;
  }

  const staged: Array<{ imageData: ImageData; dx: number; dy: number }> = [];
  for (let index = firstIndex; index < lastIndex; index += 1) {
    const imageData = context.createImageData(TILE_SIZE, TILE_SIZE);
    if (!writeTilePixelsToBuffer(imageData.data, TILE_SIZE, tiles[index], 0, 0)) {
      return false;
    }
    const dx = (index % CUSTOM_ROOM_TILE_ATLAS_COLUMNS) * TILE_SIZE;
    const dy = Math.floor(index / CUSTOM_ROOM_TILE_ATLAS_COLUMNS) * TILE_SIZE;
    staged.push({ imageData, dx, dy });
  }
  for (const { imageData, dx, dy } of staged) {
    context.putImageData(imageData, dx, dy);
  }
  return true;
}

interface CachedCustomTileAtlas {
  sourceLength: number;
  blockedGeneration: number;
  canvas: HTMLCanvasElement;
}

const customTileAtlasCache = new WeakMap<readonly unknown[], CachedCustomTileAtlas>();

/**
 * Builds and caches a 256px-wide custom-tile atlas canvas for a room's customTiles array (F303),
 * letting snapshot/chunk renderers blit each custom tile with one drawImage instead of up to 256 fillRects.
 */
export function getCustomRoomTileAtlasCanvas(
  customTiles: readonly CustomRoomTileDefinition[] | null | undefined,
): HTMLCanvasElement | null {
  if (!Array.isArray(customTiles) || customTiles.length === 0 || typeof document === 'undefined') {
    return null;
  }
  const blockedGeneration = getBlockedCustomSpritesGeneration();
  const cached = customTileAtlasCache.get(customTiles);
  if (
    cached
    && cached.sourceLength === customTiles.length
    && cached.blockedGeneration === blockedGeneration
  ) {
    return cached.canvas;
  }

  const normalized = normalizeCustomRoomTileDefinitions(customTiles);
  if (normalized.length === 0) return null;

  const rows = Math.max(1, Math.ceil(normalized.length / CUSTOM_ROOM_TILE_ATLAS_COLUMNS));
  const canvas = document.createElement('canvas');
  canvas.width = CUSTOM_ROOM_TILE_ATLAS_COLUMNS * TILE_SIZE;
  canvas.height = rows * TILE_SIZE;
  const context = canvas.getContext('2d');
  if (!context || !drawCustomRoomTileRangeToImageData(context, normalized, 0, normalized.length)) {
    return null;
  }

  customTileAtlasCache.set(customTiles, {
    sourceLength: customTiles.length,
    blockedGeneration,
    canvas,
  });
  return canvas;
}
