import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({
  default: {
    Textures: { FilterMode: { NEAREST: 0 } },
  },
}));

import { TILE_SIZE } from '../config/room';
import { DEFAULT_TRIANGLE_FILL, DEFAULT_TRIANGLE_STROKE } from '../config/trianglePiece';
import { drawTrianglePieceToContext, ensureTriangleTexture, paintTriangleCanvas } from './trianglePiecePaint';

describe('trianglePiecePaint', () => {
  it('paints opaque pixels inside a solid triangle', () => {
    const width = TILE_SIZE * 2;
    const height = TILE_SIZE * 2;
    const image = {
      data: new Uint8ClampedArray(width * height * 4),
      width,
      height,
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        createImageData: (w: number, h: number) => ({
          data: image.data,
          width: w,
          height: h,
        }),
        putImageData: vi.fn((next: { data: Uint8ClampedArray }) => {
          image.data.set(next.data);
        }),
      }),
    } as unknown as HTMLCanvasElement;

    paintTriangleCanvas(
      canvas,
      null,
      width,
      -height,
      '#FF0000',
      '#00FF00',
      null,
      true,
      true,
    );

    expect(canvas.width).toBe(width);
    expect(canvas.height).toBe(height);
    let painted = 0;
    for (let i = 0; i < image.data.length; i += 4) {
      if (image.data[i + 3] === 255) painted += 1;
    }
    expect(painted).toBeGreaterThan(width);
  });

  it('uses an injected tile sampler when painting without a Phaser scene', () => {
    const width = TILE_SIZE * 2;
    const height = TILE_SIZE * 2;
    const image = {
      data: new Uint8ClampedArray(width * height * 4),
      width,
      height,
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        createImageData: (w: number, h: number) => ({
          data: image.data,
          width: w,
          height: h,
        }),
        putImageData: vi.fn((next: { data: Uint8ClampedArray }) => {
          image.data.set(next.data);
        }),
      }),
    } as unknown as HTMLCanvasElement;
    const tilePixels = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
    for (let i = 0; i < tilePixels.length; i += 4) {
      tilePixels[i] = 10;
      tilePixels[i + 1] = 20;
      tilePixels[i + 2] = 30;
      tilePixels[i + 3] = 255;
    }
    const sampleTile = vi.fn(() => tilePixels);

    paintTriangleCanvas(
      canvas,
      null,
      width,
      -height,
      '#FF0000',
      '#00FF00',
      {
        fill: true,
        mode: 'wrap',
        slopeOnly: false,
        flipX: 'off',
        flipY: 'off',
        gids: [42],
        instanceKey: 'mint-tri',
      },
      false,
      false,
      sampleTile,
    );

    expect(sampleTile).toHaveBeenCalled();
    let tiled = 0;
    for (let i = 0; i < image.data.length; i += 4) {
      if (
        image.data[i] === 10
        && image.data[i + 1] === 20
        && image.data[i + 2] === 30
        && image.data[i + 3] === 255
      ) {
        tiled += 1;
      }
    }
    expect(tiled).toBeGreaterThan(width);
  });

  it('draws cached ramp textures into preview contexts at the ramp anchor', () => {
    const sourceCanvas = { width: TILE_SIZE, height: TILE_SIZE } as CanvasImageSource;
    const scene = {
      textures: {
        exists: vi.fn(() => true),
        addImage: vi.fn(),
        addCanvas: vi.fn(),
        get: vi.fn(() => ({ getSourceImage: () => sourceCanvas })),
      },
    };
    const drawImage = vi.fn();
    const context = {
      drawImage,
      imageSmoothingEnabled: true,
    } as unknown as CanvasRenderingContext2D;

    drawTrianglePieceToContext(
      scene as never,
      context,
      {
        anchorX: TILE_SIZE,
        anchorY: TILE_SIZE * 2,
        legX: TILE_SIZE,
        legY: -TILE_SIZE,
        fill: DEFAULT_TRIANGLE_FILL,
        stroke: DEFAULT_TRIANGLE_STROKE,
        tiles: {
          fill: false,
          mode: 'wrap',
          slopeOnly: false,
          flipX: 'off',
          flipY: 'off',
          gids: [],
          instanceKey: 'tri',
        },
        strokeOn: true,
        backgroundOn: true,
      },
      0.25,
      10,
      20,
    );

    expect(scene.textures.addImage).not.toHaveBeenCalled();
    expect(scene.textures.addCanvas).not.toHaveBeenCalled();
    expect(drawImage).toHaveBeenCalledOnce();
    const [, , , , , destX, destY, destW, destH] = drawImage.mock.calls[0];
    expect(destX).toBe(10 + Math.round(TILE_SIZE * 0.25));
    expect(destY).toBe(20 + Math.round(TILE_SIZE * 0.25));
    expect(destW).toBe(Math.max(1, Math.round(TILE_SIZE * 0.25)));
    expect(destH).toBe(Math.max(1, Math.round(TILE_SIZE * 0.25)));
  });

  it('registers static image textures and evicts unreferenced LRU triangle textures while keeping active ones', () => {
    const existing = new Set<string>();
    const removed: string[] = [];
    const activeKeyRef = { current: '' };
    const prevDocument = globalThis.document;
    globalThis.document = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
          putImageData: vi.fn(),
        }),
      }),
    } as unknown as Document;
    try {
      const setFilter = vi.fn();
      const addImage = vi.fn((key: string) => {
        existing.add(key);
        return { setFilter };
      });
      const textures = {
        exists: (key: string) => existing.has(key),
        addImage,
        remove: (key: string) => {
          existing.delete(key);
          removed.push(key);
        },
      };
      const scene = {
        textures,
        children: {
          get list() {
            return activeKeyRef.current ? [{ texture: { key: activeKeyRef.current } }] : [];
          },
        },
        game: {
          scene: {
            get scenes() {
              return [scene];
            },
          },
        },
      };
      const firstKey = ensureTriangleTexture(scene as never, TILE_SIZE, -TILE_SIZE, '#000001', '#000000', null);
      activeKeyRef.current = firstKey;
      for (let i = 2; i <= 110; i += 1) {
        const hex = `#${i.toString(16).padStart(6, '0').toUpperCase()}`;
        ensureTriangleTexture(scene as never, TILE_SIZE, -TILE_SIZE, hex, '#000000', null);
      }
      expect(addImage).toHaveBeenCalledTimes(110);
      expect(setFilter).toHaveBeenCalledWith(1);
      expect(existing.has(firstKey)).toBe(true);
      expect(removed.length).toBeGreaterThanOrEqual(10);
      expect(existing.size).toBeLessThanOrEqual(96);
    } finally {
      globalThis.document = prevDocument;
    }
  });
});
