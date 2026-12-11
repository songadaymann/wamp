import { afterEach, describe, expect, it, vi } from 'vitest';
import { setBlockedCustomSpriteIds } from '../customSprites/blocklist';
import {
  drawCustomRoomTileRangeToImageData,
  getCustomRoomTileAtlasCanvas,
} from './draw';
import type { CustomRoomTileDefinition } from './model';

function makeTile(id: string, color: string, sourceSpriteId?: string): CustomRoomTileDefinition {
  const pixels = Array<string | null>(256).fill(null);
  pixels[0] = color;
  pixels[255] = color;
  return {
    id,
    name: id,
    pixels,
    collision: 'solid',
    sourceSpriteId,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

afterEach(() => {
  setBlockedCustomSpriteIds([]);
});

describe('custom room tile ImageData batching (F303)', () => {
  it('writes all custom tiles in a single putImageData call and respects blocked art', () => {
    const putImageData = vi.fn();
    const context = {
      createImageData: (width: number, height: number) => ({
        width,
        height,
        data: new Uint8ClampedArray(width * height * 4),
      }),
      putImageData,
    } as unknown as CanvasRenderingContext2D;

    setBlockedCustomSpriteIds(['sprite-blocked']);
    const tiles = [
      makeTile('t1', '#ff2244'),
      makeTile('t2', '#00ff00', 'sprite-blocked'),
    ];
    expect(drawCustomRoomTileRangeToImageData(context, tiles, 0, tiles.length)).toBe(true);
    expect(putImageData).toHaveBeenCalledTimes(1);
    const [imageData, dx, dy] = putImageData.mock.calls[0] as [ImageData, number, number];
    expect(dx).toBe(0);
    expect(dy).toBe(0);
    expect(imageData.width).toBe(256);
    expect(imageData.height).toBe(16);
    // Tile 0 pixel (0,0) = #ff2244
    expect(Array.from(imageData.data.slice(0, 4))).toEqual([0xff, 0x22, 0x44, 0xff]);
    // Tile 1 pixel (16,0) = BLOCKED_ART_COLOR (#6f6a63)
    const blockedOffset = 16 * 4;
    expect(Array.from(imageData.data.slice(blockedOffset, blockedOffset + 4))).toEqual([0x6f, 0x6a, 0x63, 0xff]);
  });

  it('returns false when context lacks createImageData/putImageData so callers fall back cleanly', () => {
    const minimalContext = { fillRect: vi.fn() } as unknown as CanvasRenderingContext2D;
    expect(drawCustomRoomTileRangeToImageData(minimalContext, [makeTile('t1', '#112233')], 0, 1)).toBe(false);
  });

  it('caches the custom-tile atlas canvas per array and invalidates when blocked sprites change', () => {
    const prevDocument = globalThis.document;
    let createCount = 0;
    globalThis.document = {
      createElement: () => {
        createCount += 1;
        return {
          width: 0,
          height: 0,
          getContext: () => ({
            createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
            putImageData: vi.fn(),
          }),
        };
      },
    } as unknown as Document;

    try {
      const tiles = [makeTile('t1', '#336699', 'sprite-a')];
      const first = getCustomRoomTileAtlasCanvas(tiles);
      const second = getCustomRoomTileAtlasCanvas(tiles);
      expect(first).not.toBeNull();
      expect(second).toBe(first);
      expect(createCount).toBe(1);

      setBlockedCustomSpriteIds(['sprite-a']);
      const afterBlock = getCustomRoomTileAtlasCanvas(tiles);
      expect(afterBlock).not.toBe(first);
      expect(createCount).toBe(2);
    } finally {
      globalThis.document = prevDocument;
    }
  });
});
