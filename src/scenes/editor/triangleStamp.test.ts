import { describe, expect, it } from 'vitest';
import { editorState, updateEditorState, type PlacedObject } from '../../config';
import { createDefaultRoomSnapshot, cloneRoomSnapshot } from '../../persistence/roomModel';
import { captureTriangleStamp, stampedTriangleFields, triangleStampStatus } from './triangleStamp';

function triangle(overrides: Partial<PlacedObject> = {}): PlacedObject {
  return {
    id: 'triangle_piece',
    instanceId: 'tri-1',
    x: 32,
    y: 64,
    layer: 'terrain',
    triangleLegX: 48,
    triangleLegY: -64,
    triangleFill: '#111111',
    triangleStroke: '#222222',
    ...overrides,
  };
}

describe('triangle stamp paint', () => {
  it('captures tile fill onto the stamp so the checkbox survives reselection', () => {
    const previous = {
      tileFill: editorState.triangleStampTileFill,
      tileMode: editorState.triangleStampTileMode,
      slopeOnly: editorState.triangleStampTileSlopeOnly,
    };
    updateEditorState({
      triangleStampTileFill: false,
      triangleStampTileMode: 'wrap',
      triangleStampTileSlopeOnly: false,
    });
    try {
      captureTriangleStamp(triangle({
        triangleTileFill: true,
        triangleTileMode: 'pattern',
        triangleTileSlopeOnly: true,
        triangleTileGids: [10, 11],
      }));
      expect(editorState.triangleStampTileFill).toBe(true);
      expect(editorState.triangleStampTileMode).toBe('pattern');
      expect(editorState.triangleStampTileSlopeOnly).toBe(true);
    } finally {
      updateEditorState({
        triangleStampTileFill: previous.tileFill,
        triangleStampTileMode: previous.tileMode,
        triangleStampTileSlopeOnly: previous.slopeOnly,
      });
    }
  });

  it('keeps tile fill through publish-style cloneRoomSnapshot', () => {
    const room = createDefaultRoomSnapshot();
    room.placedObjects = [triangle({
      triangleTileFill: true,
      triangleTileMode: 'shuffle',
      triangleTileSlopeOnly: true,
      triangleTileFlipX: 'on',
      triangleTileFlipY: 'rand',
      triangleTileGids: [101, 102, 103],
      triangleStrokeOn: true,
      triangleBackgroundOn: false,
    })];
    const published = cloneRoomSnapshot(room);
    expect(published.placedObjects[0]).toMatchObject({
      triangleTileFill: true,
      triangleTileMode: 'shuffle',
      triangleTileSlopeOnly: true,
      triangleTileFlipX: 'on',
      triangleTileFlipY: 'rand',
      triangleTileGids: [101, 102, 103],
      triangleBackgroundOn: false,
    });
  });

  it('keeps tile fill through JSON publish round-trip (0/1 and stringified arrays)', () => {
    const room = createDefaultRoomSnapshot('9,9', { x: 9, y: 9 });
    room.placedObjects = [triangle({
      triangleTileFill: true,
      triangleTileMode: 'pattern',
      triangleTileSlopeOnly: true,
      triangleTileFlipX: 'rand',
      triangleTileFlipY: 'on',
      triangleTileGids: [7, 8, 9],
      triangleBackgroundOn: true,
      triangleStrokeOn: false,
    })];
    const wire = JSON.parse(JSON.stringify(cloneRoomSnapshot(room))) as typeof room;
    // Simulate SQLite/json quirks that sometimes revive booleans as 0/1.
    (wire.placedObjects[0] as { triangleTileFill: unknown }).triangleTileFill = 1;
    (wire.placedObjects[0] as { triangleTileSlopeOnly: unknown }).triangleTileSlopeOnly = 1;
    const restored = cloneRoomSnapshot(wire);
    expect(restored.placedObjects[0]).toMatchObject({
      triangleTileFill: true,
      triangleTileMode: 'pattern',
      triangleTileSlopeOnly: true,
      triangleTileFlipX: 'rand',
      triangleTileFlipY: 'on',
      triangleTileGids: [7, 8, 9],
      triangleStrokeOn: false,
    });
  });

  it('paints fill and stroke without changing orientation', () => {
    const previous = {
      fill: editorState.triangleStampFill,
      stroke: editorState.triangleStampStroke,
      flipX: editorState.triangleStampFlipX,
      flipY: editorState.triangleStampFlipY,
      paint: editorState.trianglePaintMode,
    };
    updateEditorState({
      triangleStampFill: '#FF0000',
      triangleStampStroke: '#00FF00',
      triangleStampFlipX: true,
      triangleStampFlipY: true,
      trianglePaintMode: true,
    });
    try {
      expect(stampedTriangleFields(triangle())).toEqual({
        triangleFill: '#FF0000',
        triangleStroke: '#00FF00',
        triangleTileFill: false,
        triangleTileMode: 'wrap',
        triangleTileSlopeOnly: false,
        triangleTileFlipX: 'off',
        triangleTileFlipY: 'off',
        triangleTileGids: [],
        triangleStrokeOn: true,
        triangleBackgroundOn: true,
      });
      expect(triangleStampStatus()).toBe('Click ramps to paint this background, stroke, and tiles.');
    } finally {
      updateEditorState({
        triangleStampFill: previous.fill,
        triangleStampStroke: previous.stroke,
        triangleStampFlipX: previous.flipX,
        triangleStampFlipY: previous.flipY,
        trianglePaintMode: previous.paint,
      });
    }
  });

  it('keeps existing tile fill when color-painting with an empty stamp selection', () => {
    const previous = {
      fill: editorState.triangleStampFill,
      stroke: editorState.triangleStampStroke,
      tileFill: editorState.triangleStampTileFill,
    };
    updateEditorState({
      triangleStampFill: '#AABBCC',
      triangleStampStroke: '#112233',
      triangleStampTileFill: false,
    });
    try {
      expect(stampedTriangleFields(triangle({
        triangleTileFill: true,
        triangleTileMode: 'shuffle',
        triangleTileSlopeOnly: true,
        triangleTileFlipX: 'on',
        triangleTileFlipY: 'rand',
        triangleTileGids: [55, 56],
      }))).toMatchObject({
        triangleFill: '#AABBCC',
        triangleStroke: '#112233',
        triangleTileFill: true,
        triangleTileMode: 'shuffle',
        triangleTileSlopeOnly: true,
        triangleTileFlipX: 'on',
        triangleTileFlipY: 'rand',
        triangleTileGids: [55, 56],
      });
    } finally {
      updateEditorState({
        triangleStampFill: previous.fill,
        triangleStampStroke: previous.stroke,
        triangleStampTileFill: previous.tileFill,
      });
    }
  });
});
