import { describe, expect, it, vi } from 'vitest';
import { RoomLightingController } from './controller';

vi.mock('phaser', () => ({ default: { WEBGL: 2, BlendModes: { ADD: 1 }, Textures: { FilterMode: { LINEAR: 0, NEAREST: 1 } } } }));

/** A render texture that records the draw calls made on it. */
function fakeRenderTexture(width: number, height: number) {
  const calls: Array<[string, ...unknown[]]> = [];
  const target: Record<string, unknown> = { width, height, calls };
  return new Proxy(target, {
    get(object, key: string) {
      if (key in object) return object[key];
      return (...args: unknown[]) => { calls.push([key, ...args]); return target; };
    },
  }) as unknown as { calls: Array<[string, ...unknown[]]> };
}

function fakeStamp(key: string) {
  const stamp = {
    key,
    displayWidth: 256,
    displayHeight: 256,
    alpha: 1,
    tint: 0xffffff,
    setOrigin: vi.fn(() => stamp),
    setDisplaySize: vi.fn((w: number, h: number) => {
      stamp.displayWidth = w;
      stamp.displayHeight = h;
      return stamp;
    }),
    setAlpha: vi.fn((a: number) => {
      stamp.alpha = a;
      return stamp;
    }),
    setTint: vi.fn((t: number) => {
      stamp.tint = t;
      return stamp;
    }),
    destroy: vi.fn(),
  };
  return stamp;
}

describe('dark-room lighting passes (F005)', () => {
  it('cuts every light out of the darkness in one pass and draws every glow in one pass', () => {
    const textures: ReturnType<typeof fakeRenderTexture>[] = [];
    const stamps: ReturnType<typeof fakeStamp>[] = [];
    const scene = {
      game: { renderer: { type: 2 } },
      time: { now: 0 },
      textures: { exists: () => true },
      make: {
        image: ({ key }: { key: string }) => {
          const stamp = fakeStamp(key);
          stamps.push(stamp);
          return stamp;
        },
      },
      add: {
        renderTexture: (_x: number, _y: number, width: number, height: number) => {
          const rt = fakeRenderTexture(width, height);
          textures.push(rt);
          return rt;
        },
        rectangle: () => fakeRenderTexture(0, 0),
      },
    };
    const controller = new RoomLightingController({ scene: scene as never, overlayDepth: 10 });
    const emitters = Array.from({ length: 6 }, (_, index) => ({
      x: 40 + index * 80, y: 120, sourceType: 'object' as const, revealRadiusPx: 30, glowRadiusPx: 24, glowColor: 0xff8800, glowAlpha: 0.5,
    }));
    controller.sync({
      roomId: '2,1',
      bounds: { x: 0, y: 0, width: 640, height: 352 },
      lighting: { mode: 'playerAuraDark', darkness: 80, radius: 50 },
      emitters,
    });

    const [overlay, glow] = textures;
    const names = (rt: typeof overlay) => rt.calls.map(([name]) => name).filter((name) => /Draw|erase|drawFrame/.test(name));
    expect(names(overlay)).toEqual(['beginDraw', ...emitters.map(() => 'batchDraw'), 'endDraw']);
    expect(overlay.calls.find(([name]) => name === 'endDraw')).toEqual(['endDraw', true]);
    expect(names(glow)).toEqual(['beginDraw', ...emitters.map(() => 'batchDraw'), 'endDraw']);
    const [auraStamp, glowStamp] = stamps;
    expect(auraStamp.key).toBe('__room_light_aura_256');
    expect(glowStamp.key).toBe('__room_light_glow_256');
    expect(glowStamp.setDisplaySize).toHaveBeenCalledWith(48, 48);
    expect(glowStamp.setAlpha).toHaveBeenCalledWith(0.5);
    expect(glowStamp.setTint).toHaveBeenCalledWith(0xff8800);
    expect(glow.calls.filter(([name]) => name === 'batchDraw')[0]).toEqual(['batchDraw', glowStamp, 16, 96]);
  });

  it('hides the empty glow texture and skips clearing it in dark rooms without glows (F011)', () => {
    const textures: ReturnType<typeof fakeRenderTexture>[] = [];
    const scene = {
      game: { renderer: { type: 2 } },
      time: { now: 0 },
      textures: { exists: () => true },
      make: { image: ({ key }: { key: string }) => fakeStamp(key) },
      add: {
        renderTexture: (_x: number, _y: number, width: number, height: number) => {
          const rt = fakeRenderTexture(width, height);
          textures.push(rt);
          return rt;
        },
        rectangle: () => fakeRenderTexture(0, 0),
      },
    };
    const controller = new RoomLightingController({ scene: scene as never, overlayDepth: 10 });
    const frame = (glowAlpha: number) => controller.sync({
      roomId: '2,1',
      bounds: { x: 0, y: 0, width: 640, height: 352 },
      lighting: { mode: 'playerAuraDark', darkness: 80, radius: 50 },
      emitters: [{ x: 40, y: 120, sourceType: 'object' as const, revealRadiusPx: 30, glowRadiusPx: 24, glowColor: 0xff8800, glowAlpha }],
    });
    frame(0.5);
    const glow = textures[1];
    const count = (name: string) => glow.calls.filter(([call]) => call === name).length;
    const lastVisible = () => glow.calls.filter(([call]) => call === 'setVisible').at(-1)?.[1];
    expect(lastVisible()).toBe(true);
    frame(0);
    expect(count('clear')).toBe(1);
    expect(lastVisible()).toBe(false);
    frame(0);
    frame(0);
    expect(count('clear')).toBe(1);
    expect(count('beginDraw')).toBe(1);
    expect(lastVisible()).toBe(false);
  });

  it('creates at most two fixed static light textures across 600 frames of flickering emitters', () => {
    const existing = new Set<string>();
    const setFilter = vi.fn();
    const addImage = vi.fn((key: string) => {
      existing.add(key);
      return { setFilter };
    });
    const createCanvas = vi.fn();
    const gradient = { addColorStop: vi.fn() };
    const prevDocument = globalThis.document;
    globalThis.document = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          createRadialGradient: () => gradient,
          clearRect: vi.fn(),
          fillRect: vi.fn(),
          fillStyle: '',
        }),
      }),
    } as unknown as Document;
    try {
      const time = { now: 0 };
      const scene = {
        game: { renderer: { type: 2 } },
        time,
        textures: {
          exists: (key: string) => existing.has(key),
          addImage,
          createCanvas,
        },
        make: { image: ({ key }: { key: string }) => fakeStamp(key) },
        add: {
          renderTexture: (_x: number, _y: number, width: number, height: number) => fakeRenderTexture(width, height),
          rectangle: () => fakeRenderTexture(0, 0),
        },
      };
      const controller = new RoomLightingController({ scene: scene as never, overlayDepth: 10 });
      for (let frameIndex = 0; frameIndex < 600; frameIndex += 1) {
        time.now = frameIndex * 16.67;
        controller.sync({
          roomId: '2,1',
          bounds: { x: 0, y: 0, width: 640, height: 352 },
          lighting: { mode: 'playerAuraDark', darkness: 85, radius: 70 },
          emitters: [
            {
              x: 120,
              y: 160,
              sourceType: 'object',
              revealRadiusPx: 64,
              glowRadiusPx: 48,
              glowColor: 0xffaa33,
              glowAlpha: 0.65,
              flicker: { speedHz: 3.2, radiusAmplitude: 0.2, alphaAmplitude: 0.15, phaseSeed: 1.4 },
            },
          ],
        });
      }
      expect(createCanvas).not.toHaveBeenCalled();
      expect(addImage).toHaveBeenCalledTimes(2);
      expect(setFilter).toHaveBeenCalledTimes(2);
      expect(setFilter).toHaveBeenNthCalledWith(1, 0);
      expect(setFilter).toHaveBeenNthCalledWith(2, 0);
      expect([...existing].sort()).toEqual(['__room_light_aura_256', '__room_light_glow_256']);
    } finally {
      globalThis.document = prevDocument;
    }
  });
});
