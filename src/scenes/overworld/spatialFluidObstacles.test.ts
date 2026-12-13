import { describe, expect, it } from 'vitest';
import { getObjectById, TRIANGLE_PIECE_OBJECT_ID } from '../../config';
import type { LoadedRoomObject } from './liveObjects';
import {
  collectLiveFluidObstacles,
  createEmptyFluidObstacles,
} from './spatialFluidObstacles';

function makeMockLoadedObject(
  objectId: string,
  overrides: Partial<LoadedRoomObject> & {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    active?: boolean;
    visible?: boolean;
    bodyEnabled?: boolean;
  } = {},
): LoadedRoomObject {
  const config = getObjectById(objectId);
  if (!config) {
    throw new Error(`Missing test object config: ${objectId}`);
  }
  const x = overrides.x ?? 0;
  const y = overrides.y ?? 0;
  const width = overrides.width ?? 16;
  const height = overrides.height ?? 16;
  const bodyEnabled = overrides.bodyEnabled ?? true;

  const sprite = {
    x,
    y,
    active: overrides.active ?? true,
    visible: overrides.visible ?? true,
    flipX: false,
    body: {
      enable: bodyEnabled,
      x,
      y,
      width,
      height,
      velocity: { x: 0, y: 0 },
    },
    getBounds: () => ({
      left: x,
      right: x + width,
      top: y,
      bottom: y + height,
    }),
  };

  return {
    config,
    sprite: sprite as unknown as LoadedRoomObject['sprite'],
    triangle: overrides.triangle,
  } as unknown as LoadedRoomObject;
}

describe('collectLiveFluidObstacles', () => {
  it('converts world-space triangle ramps and solid doors into room-local coordinates for non-(0,0) rooms', () => {
    const originX = 1280;
    const originY = 704;
    const out = createEmptyFluidObstacles();

    const triangleObj = makeMockLoadedObject(TRIANGLE_PIECE_OBJECT_ID, {
      x: originX + 160,
      y: originY + 240,
      triangle: {
        anchorX: originX + 128,
        anchorY: originY + 288,
        legX: 64,
        legY: -48,
        fill: '#888888',
        stroke: '#444444',
      },
    });

    const closedDoor = makeMockLoadedObject('door_metal', {
      x: originX + 320,
      y: originY + 192,
      width: 16,
      height: 48,
    });

    const openDoor = makeMockLoadedObject('door_metal', {
      x: originX + 368,
      y: originY + 192,
      width: 16,
      height: 48,
      bodyEnabled: false,
    });

    collectLiveFluidObstacles([triangleObj, closedDoor, openDoor], [], originX, originY, out);

    expect(out.triangles).toEqual([
      {
        anchorX: 128,
        anchorY: 288,
        legX: 64,
        legY: -48,
      },
    ]);
    expect(out.solidRects).toHaveLength(1);
    expect(out.solidRects[0]).toMatchObject({
      left: 320,
      right: 336,
      top: 192,
      bottom: 240,
    });
  });
});
