import { describe, expect, it, vi } from 'vitest';

const canvasPoolCreate2D = vi.fn((_parent: unknown, width: number, height: number) => ({
  width,
  height,
  getContext: () => ({ clearRect: vi.fn(), drawImage: vi.fn() }),
}));
const canvasPoolRemove = vi.fn();

const { MockTileSprite } = vi.hoisted(() => {
  class MockTileSprite {
    scene: unknown;
    x: number;
    y: number;
    width: number;
    height: number;
    renderer: unknown;
    canvas: { width: number; height: number };
    fillCanvas: { width: number; height: number } | null;
    fillContext: unknown;
    fillPattern: unknown = null;
    potWidth = 32;
    potHeight = 32;
    dirty = false;
    displayTexture: { key: string; get: (f?: string | number) => unknown } = null as never;
    displayFrame: { name: string; width: number; height: number; cutX: number; cutY: number; cutWidth: number; cutHeight: number; source: { image: unknown; isRenderTexture?: boolean; isGLTexture?: boolean } } = null as never;
    frame = { width: 1, height: 1, setSize: vi.fn((w: number, h: number) => { this.frame.width = w; this.frame.height = h; }) };
    updateDisplayOrigin = vi.fn();
    texture = { destroy: vi.fn(), setFilter: vi.fn() };

    constructor(scene: { sys: { renderer: unknown; textures: { get: (k: string) => unknown } } }, x: number, y: number, width: number, height: number, key: string, frame?: string | number) {
      this.scene = scene;
      this.x = x;
      this.y = y;
      this.width = width;
      this.height = height;
      this.renderer = scene.sys.renderer;
      this.canvas = { width, height };
      this.fillCanvas = { width: 32, height: 32 };
      this.fillContext = {};
      this.setTexture(key, frame);
    }

    setSize(width: number, height: number) {
      this.width = width;
      this.height = height;
      this.updateCanvas();
      return this;
    }

    setTexture(key: string, frame?: string | number) {
      this.displayTexture = (this.scene as { sys: { textures: { get: (k: string) => unknown } } }).sys.textures.get(key) as typeof this.displayTexture;
      return this.setFrame(frame);
    }

    setFrame(frame?: string | number) {
      const next = this.displayTexture.get(frame) as typeof this.displayFrame;
      this.potWidth = next.width;
      this.potHeight = next.height;
      // Mirrors Phaser TileSprite.setFrame setting canvas.width = 0.
      this.canvas.width = 0;
      this.displayFrame = next;
      this.dirty = true;
      this.updateTileTexture();
      return this;
    }

    updateTileTexture() {
      // Base implementation overridden by RoomTileSprite.
    }

    updateCanvas() {
      // Base implementation overridden by RoomTileSprite.
    }

    preDestroy() {
      const renderer = this.renderer as { gl?: unknown; deleteTexture?: (t: unknown) => void } | null;
      if (renderer?.gl && this.fillPattern) {
        renderer.deleteTexture?.(this.fillPattern);
      }
      this.fillPattern = null;
      this.texture.destroy();
    }
  }
  return { MockTileSprite };
});

vi.mock('phaser', () => ({
  default: {
    GameObjects: { TileSprite: MockTileSprite },
    Display: { Canvas: { CanvasPool: { create2D: (...args: unknown[]) => canvasPoolCreate2D(...(args as [unknown, number, number])), remove: (c: unknown) => canvasPoolRemove(c) } } },
  },
}));

const animatedTextures = new WeakSet<object>();
vi.mock('../backgrounds/animation', () => ({
  isAnimatedBackgroundTexture: (texture: object) => animatedTextures.has(texture),
}));

import { createRoomTileSprite, RoomTileSprite } from './roomTileSprite';

function createMockWebglScene(frameNumber = { current: 1 }) {
  let textureId = 0;
  const deletedTextures: unknown[] = [];
  const canvasToTexture = vi.fn((_canvas: unknown, existing?: unknown) => existing ?? { id: ++textureId });
  const deleteTexture = vi.fn((tex: unknown) => { deletedTextures.push(tex); });
  const renderer = { gl: {}, canvasToTexture, deleteTexture };
  const textureMap = new Map<string, { key: string; get: () => unknown }>();
  const registerTexture = (key: string, width = 256, height = 256, image: unknown = { key }) => {
    const tex = {
      key,
      get: () => ({
        name: '__BASE',
        width,
        height,
        cutX: 0,
        cutY: 0,
        cutWidth: width,
        cutHeight: height,
        source: { image },
      }),
    };
    textureMap.set(key, tex);
    return tex;
  };
  registerTexture('__DEFAULT', 32, 32);
  const existing = vi.fn();
  const tileSprite = vi.fn();
  const scene = {
    sys: {
      renderer,
      game: {
        getFrame: () => frameNumber.current,
        events: { once: vi.fn() },
      },
      textures: {
        exists: (key: string) => textureMap.has(key),
        get: (key: string) => textureMap.get(key),
      },
    },
    add: { existing, tileSprite },
  };
  return { scene, renderer, registerTexture, canvasToTexture, deleteTexture, deletedTextures, existing, tileSprite };
}

describe('RoomTileSprite shared WebGL fillPattern pool (F353)', () => {
  it('falls back to scene.add.tileSprite for Canvas mode and unit-test mock scenes', () => {
    const tileSprite = vi.fn(() => ({ kind: 'fallback' }));
    const mockScene = { add: { tileSprite } };
    const result = createRoomTileSprite(mockScene as never, 0, 0, 640, 352, '__retro_starfield');
    expect(tileSprite).toHaveBeenCalledWith(0, 0, 640, 352, '__retro_starfield');
    expect(result).toEqual({ kind: 'fallback' });
  });

  it('shares one WebGL fillPattern across sprites, keeps internal canvas at 1x1, and refcounts cleanup', () => {
    const { scene, registerTexture, canvasToTexture, deleteTexture } = createMockWebglScene();
    registerTexture('bg-forest-1', 512, 512);

    const a = createRoomTileSprite(scene as never, 0, 0, 640, 352, 'bg-forest-1') as unknown as InstanceType<typeof MockTileSprite>;
    const b = createRoomTileSprite(scene as never, 640, 0, 640, 352, 'bg-forest-1') as unknown as InstanceType<typeof MockTileSprite>;

    expect(a).toBeInstanceOf(RoomTileSprite);
    expect(canvasToTexture).toHaveBeenCalledTimes(1);
    expect(a.fillPattern).toBe(b.fillPattern);
    expect(a.canvas).toEqual({ width: 1, height: 1 });
    expect(a.frame.width).toBe(640);
    expect(a.frame.height).toBe(352);

    // Destroying the first sprite must NOT delete the shared pattern while the second uses it.
    a.preDestroy();
    expect(deleteTexture).not.toHaveBeenCalled();

    // Destroying the last sprite deletes the shared pattern exactly once.
    b.preDestroy();
    expect(deleteTexture).toHaveBeenCalledTimes(1);
  });

  it('re-uploads animated tiled backgrounds at most once per game frame across multiple rooms', () => {
    const frameNumber = { current: 10 };
    const { scene, registerTexture, canvasToTexture } = createMockWebglScene(frameNumber);
    const animTex = registerTexture('bg-custom-anim', 256, 256);
    animatedTextures.add(animTex);

    const a = createRoomTileSprite(scene as never, 0, 0, 640, 352, 'bg-custom-anim') as unknown as InstanceType<typeof MockTileSprite>;
    const b = createRoomTileSprite(scene as never, 640, 0, 640, 352, 'bg-custom-anim') as unknown as InstanceType<typeof MockTileSprite>;
    expect(canvasToTexture).toHaveBeenCalledTimes(1);

    // Next frame: both sprites call setTexture() in animation.ts, but GPU upload happens only once.
    frameNumber.current = 11;
    a.setTexture('bg-custom-anim');
    b.setTexture('bg-custom-anim');
    expect(canvasToTexture).toHaveBeenCalledTimes(2);
    expect(a.fillPattern).toBe(b.fillPattern);

    a.preDestroy();
    b.preDestroy();
  });
});
