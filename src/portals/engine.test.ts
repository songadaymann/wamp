import { describe, expect, it } from 'vitest';
import {
  checkPortalCrossing,
  createSpatialPortal,
  getPortalStraddleGhost,
  getPortalViewRotationRad,
  isTileCarvedByPortals,
  raycastPortalShot,
  transformVelocityThroughPortal,
  updatePortalAnimations,
} from './engine';
import {
  createEmptyPortalPair,
  type PortalTileGrid,
  type SurfaceCellKind,
} from './model';

function createGrid(rows: string[], tileSize = 16): PortalTileGrid {
  const height = rows.length;
  const width = rows[0].length;
  const charToCell = (ch: string): SurfaceCellKind => {
    switch (ch) {
      case '#':
        return 'solid';
      case 'P':
        return 'portal_wall';
      case 'F':
        return 'fizzler';
      default:
        return 'empty';
    }
  };
  return {
    width,
    height,
    tileSize,
    getCell(tx: number, ty: number): SurfaceCellKind {
      if (tx < 0 || ty < 0 || tx >= width || ty >= height) return 'solid';
      return charToCell(rows[ty][tx]);
    },
  };
}

describe('spatial portal engine', () => {
  it('places a portal on a 2-tile Portal Wall via line-of-sight raycast and nudges near corners', () => {
    const grid = createGrid([
      '##########',
      '#........#',
      '#........P',
      '#........P',
      '#........#',
      '##########',
    ]);
    const pair = createEmptyPortalPair();

    // Shoot toward the bottom Portal Wall tile (9, 3); should nudge anchor up to (9, 2..3).
    const shot = raycastPortalShot(grid, pair, 'blue', 40, 56, 152, 58);
    expect(shot.outcome).toBe('placed');
    expect(shot.portal).not.toBeNull();
    expect(shot.portal!.normal).toBe('left');
    expect(shot.portal!.carvedTiles).toEqual([
      { tx: 9, ty: 2 },
      { tx: 9, ty: 3 },
    ]);
    expect(shot.portal!.worldX).toBe(9 * 16);
    expect(shot.portal!.worldY).toBe(3 * 16);
  });

  it('blocks shots on normal solid walls and fizzles on fizzlers', () => {
    const grid = createGrid([
      '##########',
      '#...F....P',
      '#...F....P',
      '#........#',
      '##########',
    ]);
    const pair = createEmptyPortalPair();

    const fizzled = raycastPortalShot(grid, pair, 'blue', 32, 32, 152, 32);
    expect(fizzled.outcome).toBe('fizzled');
    expect(fizzled.portal).toBeNull();

    const blocked = raycastPortalShot(grid, pair, 'orange', 32, 32, 32, 4);
    expect(blocked.outcome).toBe('blocked');
    expect(blocked.portal).toBeNull();

    // Closed dynamic door blocks portal shots until opened.
    const openGrid = createGrid([
      '##########',
      '#........P',
      '#........P',
      '##########',
    ]);
    const closedDoor = { solidRects: [{ left: 72, right: 88, top: 16, bottom: 48 }] };
    const blockedByDoor = raycastPortalShot(openGrid, pair, 'blue', 24, 32, 152, 32, 900, closedDoor);
    expect(blockedByDoor.outcome).toBe('blocked');
    expect(blockedByDoor.portal).toBeNull();

    const throughOpenDoor = raycastPortalShot(openGrid, pair, 'blue', 24, 32, 152, 32, 900, { solidRects: [] });
    expect(throughOpenDoor.outcome).toBe('placed');
  });

  it('carves collision only when both blue and orange portals are linked', () => {
    const pair = createEmptyPortalPair();
    pair.blue = createSpatialPortal('blue', 4, 8, 'up', 16);

    expect(isTileCarvedByPortals(pair, 4, 8)).toBe(false);
    expect(isTileCarvedByPortals(pair, 5, 8)).toBe(false);

    pair.orange = createSpatialPortal('orange', 4, 1, 'down', 16);
    expect(isTileCarvedByPortals(pair, 4, 8)).toBe(true);
    expect(isTileCarvedByPortals(pair, 5, 8)).toBe(true);
    expect(isTileCarvedByPortals(pair, 4, 1)).toBe(true);
    expect(isTileCarvedByPortals(pair, 3, 8)).toBe(false);
  });

  it('conserves and rotates momentum across portal normals (fling, loop, bounce)', () => {
    const floor = createSpatialPortal('blue', 4, 10, 'up', 16);
    const ceiling = createSpatialPortal('orange', 4, 1, 'down', 16);
    const rightFacingWall = createSpatialPortal('orange', 0, 4, 'right', 16);

    // Infinite fall loop: floor -> ceiling preserves downward velocity.
    const loopVel = transformVelocityThroughPortal(floor, ceiling, 0, 420);
    expect(loopVel.x).toBeCloseTo(0);
    expect(loopVel.y).toBeCloseTo(420);

    // Classic Portal fling: falling into floor portal shoots horizontally out of wall portal.
    const flingVel = transformVelocityThroughPortal(floor, rightFacingWall, 0, 420);
    expect(flingVel.x).toBeCloseTo(420);
    expect(flingVel.y).toBeCloseTo(0);

    // Floor -> floor bounces straight upward while preserving rightward drift (no backwards flip!).
    const floorExit = createSpatialPortal('orange', 12, 10, 'up', 16);
    const bounceVel = transformVelocityThroughPortal(floor, floorExit, 95, 380);
    expect(bounceVel.x).toBeCloseTo(95);
    expect(bounceVel.y).toBeCloseTo(-380);

    // Living-window view rotations align exit outward normal with entry inward direction.
    expect(getPortalViewRotationRad(floor, ceiling)).toBeCloseTo(0);
    expect(getPortalViewRotationRad(floor, rightFacingWall)).toBeCloseTo(Math.PI / 2);
    expect(Math.abs(getPortalViewRotationRad(floor, floorExit))).toBeCloseTo(Math.PI);
  });

  it('detects crossing and straddling ghost cleanly', () => {
    const pair = createEmptyPortalPair();
    pair.blue = createSpatialPortal('blue', 4, 10, 'up', 16); // mouth at (80, 160)
    pair.orange = createSpatialPortal('orange', 0, 4, 'right', 16); // mouth at (16, 80)

    const ghost = getPortalStraddleGhost(pair, { x: 74, y: 148, width: 12, height: 18 });
    expect(ghost).not.toBeNull();
    expect(ghost!.exitColor).toBe('orange');

    const crossing = checkPortalCrossing(
      pair,
      { x: 74, y: 152, width: 12, height: 18 },
      { x: 0, y: 360 },
    );
    expect(crossing).not.toBeNull();
    expect(crossing!.crossed).toBe(true);
    expect(crossing!.vx).toBeCloseTo(360);
    expect(crossing!.x).toBeGreaterThan(pair.orange.worldX);
  });

  it('blooms living-window radius smoothly when player approaches linked portals', () => {
    const pair = createEmptyPortalPair();
    pair.blue = createSpatialPortal('blue', 4, 10, 'up', 16);
    pair.orange = createSpatialPortal('orange', 0, 4, 'right', 16);

    const initialBloom = pair.blue.bloom;
    for (let i = 0; i < 30; i += 1) {
      updatePortalAnimations(pair, 1 / 60, [{ x: pair.blue.worldX, y: pair.blue.worldY - 12 }]);
    }
    expect(pair.blue.bloom).toBeGreaterThan(initialBloom + 0.4);
  });
});
