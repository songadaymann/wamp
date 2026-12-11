import { describe, expect, it } from 'vitest';
import { resolveAvatarPreviewDrawGeometry } from './previews';

describe('resolveAvatarPreviewDrawGeometry', () => {
  it('draws trimmed frames at spriteSourceSize offset inside a sourceSize canvas', () => {
    expect(resolveAvatarPreviewDrawGeometry({
      frame: { x: 10, y: 20, w: 28, h: 42 },
      trimmed: true,
      spriteSourceSize: { x: 34, y: 38, w: 28, h: 42 },
      sourceSize: { w: 96, h: 84 },
    })).toEqual({
      canvasWidth: 96,
      canvasHeight: 84,
      destX: 34,
      destY: 38,
    });
  });

  it('falls back to frame dimensions and (0, 0) for untrimmed legacy atlases', () => {
    expect(resolveAvatarPreviewDrawGeometry({
      frame: { x: 0, y: 0, w: 96, h: 84 },
    })).toEqual({
      canvasWidth: 96,
      canvasHeight: 84,
      destX: 0,
      destY: 0,
    });
  });
});
