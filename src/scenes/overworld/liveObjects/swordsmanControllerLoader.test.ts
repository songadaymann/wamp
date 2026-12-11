import { describe, expect, it, vi } from 'vitest';
import { LazySwordsmanController } from './swordsmanControllerLoader';

describe('LazySwordsmanController', () => {
  it('backs off and caps load retries after failure instead of spamming dynamic imports at 60Hz', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const load = vi.fn(async () => {
      throw new Error('offline');
    });
    const controller = new LazySwordsmanController(
      { getCurrentTime: () => 123 } as never,
      load,
    );
    try {
      await controller.ensureLoaded();
      // Immediate subsequent ticks during backoff window do not re-trigger load.
      await controller.ensureLoaded();
      await controller.ensureLoaded();
      expect(load).toHaveBeenCalledTimes(1);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('respects sprite facingDirection and directionX === 0 before the AI chunk finishes loading', () => {
    const setFlipX = vi.fn();
    const controller = new LazySwordsmanController(
      { getCurrentTime: () => 456 } as never,
      async () => ({ LiveObjectSwordsmanController: class {} as never }),
    );
    const liveObject = {
      config: { facingDirection: 'left' as const },
      sprite: { x: 80, setFlipX },
      runtime: {
        directionX: -1,
        aiFacingDirectionX: -1,
        aiFacingLastFlipAt: 0,
        aiFacingLastFlipX: 0,
        aiDirectionTurnAtMs: [10],
      },
    };

    controller.resetFacingMemory(liveObject as never, -1);
    expect(liveObject.runtime.aiFacingDirectionX).toBe(-1);
    expect(liveObject.runtime.aiFacingLastFlipAt).toBe(456);
    expect(liveObject.runtime.aiFacingLastFlipX).toBe(80);
    expect(liveObject.runtime.aiDirectionTurnAtMs).toEqual([]);

    controller.applyFacing(liveObject as never, null, 0);
    expect(setFlipX).not.toHaveBeenCalled();

    // Left-authored sprite facing right (+1) must be flipped horizontally.
    controller.applyFacing(liveObject as never, null, 1);
    expect(setFlipX).toHaveBeenCalledWith(true);
    expect(liveObject.runtime.aiFacingDirectionX).toBe(1);
  });
});
