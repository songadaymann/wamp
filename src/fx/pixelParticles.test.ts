import { beforeEach, describe, expect, it, vi } from 'vitest';

const performanceModeMock = vi.hoisted(() => ({ mode: 'standard' as 'standard' | 'battery-saver' }));
const reducedMotionMock = vi.hoisted(() => ({ reduced: false }));

vi.mock('../performance/devicePerformanceMode', () => ({
  getDevicePerformanceMode: () => performanceModeMock.mode,
}));
vi.mock('../ui/reducedMotion', () => ({
  prefersReducedMotion: () => reducedMotionMock.reduced,
}));

import { PixelParticleController } from './pixelParticles';

function createMockScene() {
  const graphics = {
    active: true,
    setDepth: vi.fn(),
    clear: vi.fn(),
    fillStyle: vi.fn(),
    fillRect: vi.fn(),
    destroy: vi.fn(() => {
      graphics.active = false;
    }),
  };
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const scene = {
    add: {
      graphics: vi.fn(() => graphics),
    },
    events: {
      on: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
        const set = listeners.get(event) ?? new Set();
        set.add(fn);
        listeners.set(event, set);
      }),
      off: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
        listeners.get(event)?.delete(fn);
      }),
    },
  };
  return { scene, graphics, listeners };
}

describe('PixelParticleController', () => {
  beforeEach(() => {
    performanceModeMock.mode = 'standard';
    reducedMotionMock.reduced = false;
    vi.clearAllMocks();
  });

  it('gracefully no-ops when scene is headless or mocked without add.graphics', () => {
    const controller = new PixelParticleController({} as never);
    expect(controller.burst({ x: 0, y: 0, count: 10, colors: [0xffffff] })).toBe(0);
    expect(controller.getActiveCount()).toBe(0);
    expect(() => controller.destroy()).not.toThrow();
  });

  it('caps active particles at 64, unsubscribes when expired, and cleans up on destroy', () => {
    const { scene, graphics } = createMockScene();
    const controller = new PixelParticleController(scene as never);

    expect(controller.burst({ x: 10, y: 20, count: 80, colors: [0xffe599], lifeMsMin: 100, lifeMsMax: 100 })).toBe(64);
    expect(controller.getActiveCount()).toBe(64);
    expect(scene.events.on).toHaveBeenCalledTimes(1);

    controller.step(50);
    controller.step(50);
    controller.step(50);
    expect(controller.getActiveCount()).toBe(0);
    expect(scene.events.off).toHaveBeenCalledTimes(1);

    controller.destroy();
    expect(graphics.destroy).toHaveBeenCalledTimes(1);
  });

  it('skips bursts in Reduced Motion and scales count down in Battery Saver', () => {
    const { scene } = createMockScene();
    const controller = new PixelParticleController(scene as never);

    reducedMotionMock.reduced = true;
    expect(controller.burst({ x: 0, y: 0, count: 20, colors: [0xffffff] })).toBe(0);

    reducedMotionMock.reduced = false;
    performanceModeMock.mode = 'battery-saver';
    expect(controller.burst({ x: 0, y: 0, count: 20, colors: [0xffffff] })).toBe(9);
  });
});
