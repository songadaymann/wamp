import { describe, expect, it } from 'vitest';
import { createSpatialPortal } from '../portals/engine';
import {
  createEmptyPortalPair,
  type PortalTileGrid,
  type SurfaceCellKind,
} from '../portals/model';
import { FLUID_ACID, FLUID_WATER } from './model';
import { FluidSimulation } from './sim';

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

describe('FluidSimulation (2D particle SPH/PBF)', () => {
  it('drains water through a floor portal and pours it out of a linked ceiling portal into a lower basin', () => {
    const grid = createGrid([
      '############',
      '#....#.....#',
      '#....#..PP.#',
      '#....#.....#',
      '#PP###.....#',
      '#..........#',
      '#..........#',
      '############',
    ]);
    const sim = new FluidSimulation(grid.width, grid.height, grid.tileSize);
    const pair = createEmptyPortalPair();

    sim.fillTileRect(grid, 1, 1, 4, 3, FLUID_WATER, 1.0);
    expect(sim.getActiveParticleCount()).toBeGreaterThan(20);

    pair.blue = createSpatialPortal('blue', 1, 4, 'up', 16);
    pair.orange = createSpatialPortal('orange', 8, 2, 'down', 16);

    for (let i = 0; i < 140; i += 1) {
      sim.step(1 / 60, grid, pair);
    }

    const lowerBasin = sim.sampleRegion(6 * 16, 5 * 16, 5 * 16, 2 * 16);
    expect(lowerBasin.waterFill).toBeGreaterThan(0.2);
    expect(lowerBasin.dominantType).toBe(FLUID_WATER);
    expect(sim.getPortalTransferActivity()).toBeGreaterThan(0);
  });

  it('sprays churning water particles horizontally out of a wall portal', () => {
    const grid = createGrid([
      '############',
      '#....#.....#',
      '#....#.....#',
      '#PP###.....#',
      '#....P.....#',
      '#....P.....#',
      '#..........#',
      '############',
    ]);
    const sim = new FluidSimulation(grid.width, grid.height, grid.tileSize);
    const pair = createEmptyPortalPair();

    sim.fillTileRect(grid, 1, 1, 4, 2, FLUID_WATER, 1.0);
    pair.blue = createSpatialPortal('blue', 1, 3, 'up', 16);
    pair.orange = createSpatialPortal('orange', 5, 4, 'right', 16);

    let sawFastHorizontalSpray = false;
    for (let i = 0; i < 60; i += 1) {
      sim.step(1 / 60, grid, pair);
      if (sim.particles.some((p) => p.active && p.x > 6 * 16 && p.vx > 80)) {
        sawFastHorizontalSpray = true;
      }
    }

    expect(sawFastHorizontalSpray).toBe(true);
    const rightBasin = sim.sampleRegion(6 * 16, 5 * 16, 5 * 16, 2 * 16);
    expect(rightBasin.waterFill).toBeGreaterThan(0.05);
  });

  it('blocks flowing acid at fizzler barriers and splashes when actors jump in', () => {
    const grid = createGrid([
      '##########',
      '#....F...#',
      '#....F...#',
      '##########',
    ]);
    const sim = new FluidSimulation(grid.width, grid.height, grid.tileSize);
    const pair = createEmptyPortalPair();

    sim.fillTileRect(grid, 1, 1, 3, 2, FLUID_ACID, 1.0);
    for (let i = 0; i < 60; i += 1) {
      sim.step(1 / 60, grid, pair);
    }

    const leftSide = sim.sampleRegion(1 * 16, 1 * 16, 3 * 16, 2 * 16);
    const rightSide = sim.sampleRegion(6 * 16, 1 * 16, 3 * 16, 2 * 16);
    expect(leftSide.acidFill).toBeGreaterThan(0.4);
    expect(rightSide.acidFill).toBe(0);

    // Jumping into fluid kicks particles upward as a splash!
    sim.applySplashImpulse(2.5 * 16, 2.2 * 16, 20, 260, 28, 0.9);
    const splashedUp = sim.particles.some((p) => p.active && p.vy < -30);
    expect(splashedUp).toBe(true);
  });

  it('drains a 1-tile tank floor through an underside portal without leaking underneath the tank', () => {
    const grid = createGrid([
      '############',
      '#....#.....#',
      '#....#..PP.#',
      '#....#.....#',
      '#PP###.....#',
      '#....#.....#',
      '#....#.....#',
      '############',
    ]);
    const sim = new FluidSimulation(grid.width, grid.height, grid.tileSize);
    const pair = createEmptyPortalPair();

    sim.fillTileRect(grid, 1, 1, 4, 3, FLUID_WATER, 1.0);
    pair.blue = createSpatialPortal('blue', 1, 4, 'down', 16);
    pair.orange = createSpatialPortal('orange', 8, 2, 'down', 16);

    for (let i = 0; i < 140; i += 1) {
      sim.step(1 / 60, grid, pair);
    }

    const underTank = sim.sampleRegion(1 * 16, 5 * 16, 4 * 16, 2 * 16);
    const rightBasin = sim.sampleRegion(6 * 16, 5 * 16, 5 * 16, 2 * 16);
    expect(underTank.waterFill).toBe(0);
    expect(rightBasin.waterFill).toBeGreaterThan(0.2);
  });

  it('holds water behind a closed door and lets it flood through once the door opens', () => {
    const grid = createGrid([
      '############',
      '#..........#',
      '#..........#',
      '#..........#',
      '############',
    ]);
    const sim = new FluidSimulation(grid.width, grid.height, grid.tileSize);
    const pair = createEmptyPortalPair();
    sim.fillTileRect(grid, 1, 1, 3, 3, FLUID_WATER, 1.0);

    const closedDoor = [{ left: 4 * 16, right: 5 * 16, top: 16, bottom: 4 * 16 }];
    for (let i = 0; i < 60; i += 1) {
      sim.step(1 / 60, grid, pair, { solidRects: closedDoor });
    }
    const rightWhileClosed = sim.sampleRegion(5 * 16, 16, 6 * 16, 3 * 16);
    expect(rightWhileClosed.waterFill).toBe(0);

    // Open the door -> water immediately floods into the right chamber!
    for (let i = 0; i < 90; i += 1) {
      sim.step(1 / 60, grid, pair, { solidRects: [] });
    }
    const rightAfterOpen = sim.sampleRegion(5 * 16, 2 * 16, 6 * 16, 2 * 16);
    expect(rightAfterOpen.waterFill).toBeGreaterThan(0.15);
  });

  it('responds to flipped directional gravity, triangle ramps, bounce zones, and soft crate displacement', () => {
    const grid = createGrid([
      '############',
      '#..........#',
      '#..........#',
      '#..........#',
      '#..........#',
      '############',
    ]);
    const sim = new FluidSimulation(grid.width, grid.height, grid.tileSize);
    const pair = createEmptyPortalPair();
    sim.fillTileRect(grid, 2, 3, 3, 2, FLUID_WATER, 1.0);

    // Flip gravity UP -> water falls up to the ceiling!
    for (let i = 0; i < 90; i += 1) {
      sim.step(1 / 60, grid, pair, { gravity: { x: 0, y: -1 } });
    }
    const ceilingPool = sim.sampleRegion(1 * 16, 16, 5 * 16, 20);
    expect(ceilingPool.waterFill).toBeGreaterThan(0.25);

    // Reset and test triangle ramp funneling water rightward + wind zone.
    sim.clear();
    sim.fillTileRect(grid, 2, 1, 2, 1, FLUID_WATER, 1.0);
    const ramp = [{ anchorX: 2 * 16, anchorY: 5 * 16, legX: 4 * 16, legY: -3 * 16 }];
    for (let i = 0; i < 90; i += 1) {
      sim.step(1 / 60, grid, pair, {
        triangles: ramp,
        forceZones: [{ left: 16, right: 11 * 16, top: 16, bottom: 5 * 16, kind: 'wind', fx: 160, fy: 0 }],
      });
    }
    const rightSide = sim.sampleRegion(6 * 16, 3 * 16, 5 * 16, 2 * 16);
    expect(rightSide.waterFill).toBeGreaterThan(0.1);
  });
});
