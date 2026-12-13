import { triangleEdges } from '../config/trianglePiece';
import {
  checkPortalCrossing,
  transformVelocityThroughPortal,
} from '../portals/engine';
import {
  getNormalVector,
  getTangentVector,
  isPortalPairLinked,
  type PortalPairState,
  type PortalTileGrid,
  type SpatialPortal,
} from '../portals/model';
import {
  FLUID_ACID,
  FLUID_EMPTY,
  FLUID_LAVA,
  FLUID_WATER,
  type FluidDisplacerRect,
  type FluidForceZone,
  type FluidParticle,
  type FluidRegionSample,
  type FluidSolidRect,
  type FluidStepEnvironment,
  type FluidTriangleSolid,
  type FluidType,
  type NonEmptyFluidType,
} from './model';

const MAX_PARTICLES = 420;
const INTERACTION_RADIUS = 17.5;
const INV_INTERACTION_RADIUS = 1 / INTERACTION_RADIUS;
const REST_DENSITY = 2.6;
const STIFFNESS = 38;
const NEAR_STIFFNESS = 82;
const LINEAR_VISCOSITY = 0.09;
const QUAD_VISCOSITY = 0.04;
const PARTICLE_GRAVITY = 680;
const MAX_PARTICLE_SPEED = 560;
const PARTICLE_WALL_RADIUS = 4.2;

/**
 * Real-time 2D particle fluid simulator using Clavet Double-Density Relaxation (SPH/PBF).
 * Produces organic splashing pools, buoyant currents, waves, and thick churning waterfalls
 * that pour seamlessly through linked spatial portals at 60fps with zero per-frame allocations.
 */
export class FluidSimulation {
  readonly roomWidthPx: number;
  readonly roomHeightPx: number;
  readonly tileSize: number;
  readonly tileCols: number;
  readonly tileRows: number;
  readonly particles: FluidParticle[];

  private activeCount = 0;
  private portalTransferActivity = 0;

  // Spatial hash buckets (16px grid) — pre-allocated flat linked lists for zero GC.
  private readonly hashCols: number;
  private readonly hashRows: number;
  private readonly bucketHead: Int32Array;
  private readonly particleNext: Int32Array;
  private readonly neighborIdx = new Int32Array(64);
  private readonly neighborQ = new Float32Array(64);

  constructor(tileCols: number, tileRows: number, tileSize = 16) {
    this.tileCols = tileCols;
    this.tileRows = tileRows;
    this.tileSize = tileSize;
    this.roomWidthPx = tileCols * tileSize;
    this.roomHeightPx = tileRows * tileSize;

    this.hashCols = Math.max(1, Math.ceil(this.roomWidthPx / INTERACTION_RADIUS));
    this.hashRows = Math.max(1, Math.ceil(this.roomHeightPx / INTERACTION_RADIUS));
    this.bucketHead = new Int32Array(this.hashCols * this.hashRows);
    this.particleNext = new Int32Array(MAX_PARTICLES);

    this.particles = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      type: FLUID_WATER,
      x: 0,
      y: 0,
      prevX: 0,
      prevY: 0,
      vx: 0,
      vy: 0,
      portalCooldownSec: 0,
    }));
  }

  clear(): void {
    for (const p of this.particles) {
      p.active = false;
      p.vx = 0;
      p.vy = 0;
      p.portalCooldownSec = 0;
    }
    this.activeCount = 0;
    this.portalTransferActivity = 0;
  }

  getActiveParticleCount(): number {
    return this.activeCount;
  }

  getPortalTransferActivity(): number {
    return this.portalTransferActivity;
  }

  private spawnParticle(
    type: NonEmptyFluidType,
    x: number,
    y: number,
    vx = 0,
    vy = 0,
  ): boolean {
    for (const p of this.particles) {
      if (!p.active) {
        p.active = true;
        p.type = type;
        p.x = x;
        p.y = y;
        p.prevX = x;
        p.prevY = y;
        p.vx = vx;
        p.vy = vy;
        p.portalCooldownSec = 0;
        this.activeCount += 1;
        return true;
      }
    }
    return false;
  }

  /** Spawns a dense 2x2 grid of particles inside each empty tile of a rectangle. */
  fillTileRect(
    grid: PortalTileGrid,
    tx: number,
    ty: number,
    tw: number,
    th: number,
    type: NonEmptyFluidType,
    fill = 1.0,
  ): void {
    const ts = this.tileSize;
    const rowsPerTile = fill >= 0.75 ? 2 : 1;
    for (let gy = ty; gy < ty + th; gy += 1) {
      for (let gx = tx; gx < tx + tw; gx += 1) {
        if (grid.getCell(gx, gy) !== 'empty') continue;
        for (let sy = 0; sy < rowsPerTile; sy += 1) {
          for (let sx = 0; sx < 2; sx += 1) {
            const jitterX = (((gx * 7 + gy * 13 + sx * 3) % 5) - 2) * 0.45;
            const jitterY = (((gx * 11 + gy * 5 + sy * 7) % 5) - 2) * 0.45;
            const px = gx * ts + (sx + 0.5) * (ts * 0.5) + jitterX;
            const py = gy * ts + (sy + 0.5) * (ts / rowsPerTile) + jitterY;
            if (!this.spawnParticle(type, px, py, 0, 0)) {
              return;
            }
          }
        }
      }
    }
  }

  /** Spawns particles from individual seeded tile coordinates (used by WAMP room snapshots). */
  seedFromFluidTiles(
    grid: PortalTileGrid,
    tiles: readonly { tx: number; ty: number; type: NonEmptyFluidType }[],
  ): void {
    const ts = this.tileSize;
    // Cap particles per tile automatically when a room paints huge pools so we stay smooth.
    const perTile = tiles.length > 105 ? 2 : 4;
    for (const tile of tiles) {
      if (perTile === 4) {
        for (let sy = 0; sy < 2; sy += 1) {
          for (let sx = 0; sx < 2; sx += 1) {
            const px = tile.tx * ts + (sx + 0.5) * (ts * 0.5);
            const py = tile.ty * ts + (sy + 0.5) * (ts * 0.5);
            if (!this.spawnParticle(tile.type, px, py, 0, 0)) return;
          }
        }
      } else {
        for (let sx = 0; sx < 2; sx += 1) {
          const px = tile.tx * ts + (sx + 0.5) * (ts * 0.5);
          const py = tile.ty * ts + ts * 0.55;
          if (!this.spawnParticle(tile.type, px, py, 0, 0)) return;
        }
      }
      void grid;
    }
  }

  /** Pours fresh fluid particles around `(worldX, worldY)` (Fluid Bucket tool). */
  pour(
    grid: PortalTileGrid,
    _pair: PortalPairState,
    worldX: number,
    worldY: number,
    radiusPx: number,
    type: NonEmptyFluidType,
    count = 3,
  ): void {
    const ts = this.tileSize;
    for (let i = 0; i < count; i += 1) {
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + (this.activeCount * 1.7);
      const dist = (i === 0 ? 0.15 : 0.65) * Math.min(radiusPx * 0.55, 9);
      const px = worldX + Math.cos(angle) * dist;
      const py = worldY + Math.sin(angle) * dist;
      const tx = Math.floor(px / ts);
      const ty = Math.floor(py / ts);
      if (tx < 0 || ty < 0 || tx >= this.tileCols || ty >= this.tileRows) continue;
      if (grid.getCell(tx, ty) !== 'empty') continue;

      // Avoid stacking directly on top of an existing particle.
      let crowded = false;
      for (const p of this.particles) {
        if (!p.active) continue;
        const dx = p.x - px;
        const dy = p.y - py;
        if (dx * dx + dy * dy < 16) {
          crowded = true;
          break;
        }
      }
      if (crowded) continue;
      this.spawnParticle(type, px, py, Math.cos(angle) * 20, 35);
    }
  }

  /** Drains/absorbs particles within `radiusPx` of `(worldX, worldY)`. */
  absorb(worldX: number, worldY: number, radiusPx: number): void {
    const r2 = radiusPx * radiusPx;
    for (const p of this.particles) {
      if (!p.active) continue;
      const dx = p.x - worldX;
      const dy = p.y - worldY;
      if (dx * dx + dy * dy <= r2) {
        p.active = false;
        this.activeCount = Math.max(0, this.activeCount - 1);
      }
    }
  }

  /**
   * Injects a real splash/wake impulse into nearby particles when a player, crate,
   * or rolling ball enters or moves through a pool!
   */
  applySplashImpulse(
    worldX: number,
    worldY: number,
    actorVx: number,
    actorVy: number,
    radiusPx = 22,
    strength = 0.65,
  ): void {
    const r2 = radiusPx * radiusPx;
    for (const p of this.particles) {
      if (!p.active) continue;
      const dx = p.x - worldX;
      const dy = p.y - worldY;
      const dist2 = dx * dx + dy * dy;
      if (dist2 > r2 || dist2 < 0.01) continue;
      const dist = Math.sqrt(dist2);
      const falloff = 1 - dist / radiusPx;
      const nx = dx / dist;
      const ny = dy / dist;
      const impactSpeed = Math.hypot(actorVx, actorVy);
      // Outward radial splash + dramatic upward crown plume when diving into water!
      p.vx += (nx * impactSpeed * 0.55 + actorVx * 0.25) * falloff * strength;
      p.vy += (Math.min(0, ny) * impactSpeed * 0.35 - Math.max(0, actorVy) * 0.78) * falloff * strength;
    }
  }

  /** Samples fluid presence & average current velocity inside a world-space rectangle. */
  sampleRegion(x: number, y: number, width: number, height: number): FluidRegionSample {
    const pad = 4;
    const minX = x - pad;
    const maxX = x + width + pad;
    const minY = y - pad;
    const maxY = y + height + pad;

    let waterCount = 0;
    let acidCount = 0;
    let lavaCount = 0;
    let sumVx = 0;
    let sumVy = 0;

    for (const p of this.particles) {
      if (!p.active) continue;
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      sumVx += p.vx;
      sumVy += p.vy;
      if (p.type === FLUID_WATER) waterCount += 1;
      else if (p.type === FLUID_ACID) acidCount += 1;
      else if (p.type === FLUID_LAVA) lavaCount += 1;
    }

    const totalCount = waterCount + acidCount + lavaCount;
    // Reference capacity: ~4 particles per 16x16 tile area.
    const expectedFull = Math.max(2.2, ((width * height) / (this.tileSize * this.tileSize)) * 3.4);
    const waterFill = Math.min(1, waterCount / expectedFull);
    const acidFill = Math.min(1, acidCount / expectedFull);
    const lavaFill = Math.min(1, lavaCount / expectedFull);
    const totalFill = Math.min(1, totalCount / expectedFull);

    let dominantType: FluidType = FLUID_EMPTY;
    let best = 0;
    if (waterCount > best) {
      best = waterCount;
      dominantType = FLUID_WATER;
    }
    if (acidCount > best) {
      best = acidCount;
      dominantType = FLUID_ACID;
    }
    if (lavaCount > best) {
      dominantType = FLUID_LAVA;
    }

    return {
      waterFill,
      acidFill,
      lavaFill,
      totalFill,
      dominantType,
      flowVx: totalCount > 0 ? sumVx / totalCount : 0,
      flowVy: totalCount > 0 ? sumVy / totalCount : 0,
      particleCount: totalCount,
    };
  }

  /** Steps the 2D SPH/PBF particle simulation with 2 stable substeps per frame. */
  step(
    dtSec: number,
    grid: PortalTileGrid,
    pair: PortalPairState,
    env?: FluidStepEnvironment,
  ): void {
    const safeDt = Math.min(1 / 30, Math.max(1 / 240, dtSec));
    if (this.activeCount === 0) {
      this.portalTransferActivity *= Math.pow(0.05, safeDt);
      return;
    }

    const gx = env?.gravity?.x ?? 0;
    const gy = env?.gravity?.y ?? 1;
    const solidRects = env?.solidRects;
    const triangles = env?.triangles;
    const displacers = env?.displacers;
    const forceZones = env?.forceZones;

    const subSteps = 2;
    const subDt = safeDt / subSteps;
    let crossedCount = 0;

    for (let s = 0; s < subSteps; s += 1) {
      this.buildSpatialHash();
      this.applyViscosity(subDt);
      this.applyForceZones(subDt, forceZones);
      this.integratePositions(subDt, gx, gy);
      this.doubleDensityRelaxation(subDt);
      crossedCount += this.resolvePortalsAndWalls(
        subDt,
        grid,
        pair,
        gx,
        gy,
        solidRects,
        triangles,
        displacers,
      );
    }

    const instantActivity = Math.min(1, crossedCount * 0.25);
    this.portalTransferActivity = Math.max(
      instantActivity,
      this.portalTransferActivity * Math.pow(0.08, safeDt),
    );
  }

  private applyForceZones(
    dt: number,
    forceZones: readonly FluidForceZone[] | undefined,
  ): void {
    if (!forceZones || forceZones.length === 0) return;

    for (const p of this.particles) {
      if (!p.active) continue;
      for (const zone of forceZones) {
        if (p.x < zone.left || p.x > zone.right || p.y < zone.top || p.y > zone.bottom) {
          continue;
        }
        if (zone.kind === 'bounce') {
          if (zone.fx !== 0) p.vx = zone.fx;
          if (zone.fy !== 0) p.vy = zone.fy;
        } else if (zone.kind === 'tornado') {
          const cx = (zone.left + zone.right) * 0.5;
          const pullX = (cx - p.x) * 10;
          const swirlX = Math.sin(p.y * 0.14 + p.x * 0.08) * 180;
          p.vx += (pullX + swirlX + zone.fx) * dt;
          p.vy += zone.fy * dt;
        } else {
          // wind or conveyor acceleration
          p.vx += zone.fx * dt;
          p.vy += zone.fy * dt;
        }
      }
    }
  }

  private buildSpatialHash(): void {
    this.bucketHead.fill(-1);
    const cols = this.hashCols;
    const rows = this.hashRows;

    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i];
      if (!p.active) continue;
      const hx = Math.max(0, Math.min(cols - 1, Math.floor(p.x * INV_INTERACTION_RADIUS)));
      const hy = Math.max(0, Math.min(rows - 1, Math.floor(p.y * INV_INTERACTION_RADIUS)));
      const bucket = hy * cols + hx;
      this.particleNext[i] = this.bucketHead[bucket];
      this.bucketHead[bucket] = i;
    }
  }

  private applyViscosity(dt: number): void {
    const cols = this.hashCols;
    const rows = this.hashRows;

    for (let i = 0; i < this.particles.length; i += 1) {
      const pi = this.particles[i];
      if (!pi.active) continue;

      const hx = Math.max(0, Math.min(cols - 1, Math.floor(pi.x * INV_INTERACTION_RADIUS)));
      const hy = Math.max(0, Math.min(rows - 1, Math.floor(pi.y * INV_INTERACTION_RADIUS)));

      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = hy + dy;
        if (ny < 0 || ny >= rows) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = hx + dx;
          if (nx < 0 || nx >= cols) continue;
          let j = this.bucketHead[ny * cols + nx];
          while (j !== -1) {
            if (j > i) {
              const pj = this.particles[j];
              const rx = pj.x - pi.x;
              const ry = pj.y - pi.y;
              const dist2 = rx * rx + ry * ry;
              if (dist2 > 1e-4 && dist2 < INTERACTION_RADIUS * INTERACTION_RADIUS) {
                const dist = Math.sqrt(dist2);
                const q = dist * INV_INTERACTION_RADIUS;
                const invDist = 1 / dist;
                const ux = rx * invDist;
                const uy = ry * invDist;
                const inwardVel = (pi.vx - pj.vx) * ux + (pi.vy - pj.vy) * uy;
                if (inwardVel > 0) {
                  const impulse =
                    dt * (1 - q) * (LINEAR_VISCOSITY * inwardVel + QUAD_VISCOSITY * inwardVel * inwardVel);
                  const ix = ux * impulse * 0.5;
                  const iy = uy * impulse * 0.5;
                  pi.vx -= ix;
                  pi.vy -= iy;
                  pj.vx += ix;
                  pj.vy += iy;
                }
              }
            }
            j = this.particleNext[j];
          }
        }
      }
    }
  }

  private integratePositions(dt: number, gx: number, gy: number): void {
    const accelX = gx * PARTICLE_GRAVITY * dt;
    const accelY = gy * PARTICLE_GRAVITY * dt;
    for (const p of this.particles) {
      if (!p.active) continue;
      p.portalCooldownSec = Math.max(0, p.portalCooldownSec - dt);
      p.vx = Math.max(-MAX_PARTICLE_SPEED, Math.min(MAX_PARTICLE_SPEED, p.vx + accelX));
      p.vy = Math.max(-MAX_PARTICLE_SPEED, Math.min(MAX_PARTICLE_SPEED, p.vy + accelY));
      p.prevX = p.x;
      p.prevY = p.y;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  private doubleDensityRelaxation(dt: number): void {
    const cols = this.hashCols;
    const rows = this.hashRows;
    const dt2 = dt * dt;

    for (let i = 0; i < this.particles.length; i += 1) {
      const pi = this.particles[i];
      if (!pi.active) continue;

      const hx = Math.max(0, Math.min(cols - 1, Math.floor(pi.x * INV_INTERACTION_RADIUS)));
      const hy = Math.max(0, Math.min(rows - 1, Math.floor(pi.y * INV_INTERACTION_RADIUS)));

      let density = 0;
      let nearDensity = 0;
      let neighborCount = 0;

      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = hy + dy;
        if (ny < 0 || ny >= rows) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = hx + dx;
          if (nx < 0 || nx >= cols) continue;
          let j = this.bucketHead[ny * cols + nx];
          while (j !== -1) {
            if (j !== i) {
              const pj = this.particles[j];
              const rx = pj.x - pi.x;
              const ry = pj.y - pi.y;
              const dist2 = rx * rx + ry * ry;
              if (dist2 > 1e-4 && dist2 < INTERACTION_RADIUS * INTERACTION_RADIUS) {
                const q = 1 - Math.sqrt(dist2) * INV_INTERACTION_RADIUS;
                density += q * q;
                nearDensity += q * q * q;
                if (neighborCount < 64) {
                  this.neighborIdx[neighborCount] = j;
                  this.neighborQ[neighborCount] = q;
                  neighborCount += 1;
                }
              }
            }
            j = this.particleNext[j];
          }
        }
      }

      const pressure = STIFFNESS * (density - REST_DENSITY);
      const nearPressure = NEAR_STIFFNESS * nearDensity;
      let dispX = 0;
      let dispY = 0;

      for (let k = 0; k < neighborCount; k += 1) {
        const pj = this.particles[this.neighborIdx[k]];
        const q = this.neighborQ[k];
        const rx = pj.x - pi.x;
        const ry = pj.y - pi.y;
        const dist = Math.hypot(rx, ry);
        if (dist < 1e-4) continue;
        const mag = dt2 * (pressure * q + nearPressure * q * q);
        const clampedMag = Math.max(-2.6, Math.min(2.6, mag));
        const ux = rx / dist;
        const uy = ry / dist;
        const dx = ux * clampedMag * 0.5;
        const dy = uy * clampedMag * 0.5;
        pj.x += dx;
        pj.y += dy;
        dispX -= dx;
        dispY -= dy;
      }

      pi.x += dispX;
      pi.y += dispY;
    }
  }

  private tryDrainParticleThroughPortal(
    p: FluidParticle,
    grid: PortalTileGrid,
    entry: SpatialPortal,
    exit: SpatialPortal,
    gx: number,
    gy: number,
  ): boolean {
    const ts = this.tileSize;
    const nIn = getNormalVector(entry.normal);
    const tIn = getTangentVector(entry.normal);
    const relX = p.x - entry.worldX;
    const relY = p.y - entry.worldY;
    const normalDist = relX * nIn.x + relY * nIn.y;
    const tangentDist = relX * tIn.x + relY * tIn.y;

    const halfSpan = entry.mouthLengthPx * 0.5 - 1;
    if (Math.abs(tangentDist) > halfSpan) return false;

    // 1. Standard front-face intake (fluid resting on portal face in gravity direction, or pressing into it).
    const gravityIntoPortal = -(gx * nIn.x + gy * nIn.y);
    const speedIntoPortal = -(p.vx * nIn.x + p.vy * nIn.y);
    const onFrontMouth =
      normalDist >= -6 &&
      normalDist <= (gravityIntoPortal > 0.5 ? 9 : 7) &&
      (gravityIntoPortal >= -0.2 || speedIntoPortal > 25);

    // 2. Backside 1-tile tank drain: portal placed on the opposite side of a 1-tile tank wall
    // (when gravity pushes fluid toward that wall from the backside, e.g., underside of a floor tank
    // under normal gravity, or topside of a ceiling tank under inverted gravity!).
    let onTankBackside = false;
    if (gx * nIn.x + gy * nIn.y > 0.5) {
      // Backside face lies 1 tile behind the portal's mouth plane along -nIn.
      const backFaceDist = -(relX * nIn.x + relY * nIn.y) - ts;
      if (backFaceDist >= -2 && backFaceDist <= 10) {
        const tx = Math.floor(p.x / ts);
        const ty = Math.floor(p.y / ts);
        if (tx >= 0 && ty >= 0 && tx < this.tileCols && ty < this.tileRows && grid.getCell(tx, ty) === 'empty') {
          onTankBackside = true;
        }
      }
    }

    if (!onFrontMouth && !onTankBackside) return false;

    const nOut = getNormalVector(exit.normal);
    const tOut = getTangentVector(exit.normal);
    const outHalfSpan = Math.max(2, exit.mouthLengthPx * 0.5 - 4);
    const clampedTangent = Math.max(-outHalfSpan, Math.min(outHalfSpan, -tangentDist));

    const minExitSpeed =
      exit.normal === 'left' || exit.normal === 'right'
        ? 235
        : exit.normal === 'up'
          ? 220
          : 120;

    // Give hydrostatic drain particles a natural entry speed if resting in a tank.
    const effectiveVx = onTankBackside ? p.vx * 0.3 : p.vx;
    const effectiveVy = onTankBackside ? Math.max(175, Math.abs(p.vy)) : p.vy;
    const outVel =
      onTankBackside
        ? {
            x: nOut.x * minExitSpeed + (exit.normal === 'left' || exit.normal === 'right' ? 0 : clampedTangent * 1.4),
            y: nOut.y * minExitSpeed + (exit.normal === 'left' || exit.normal === 'right' ? -36 * gy : 0),
          }
        : transformVelocityThroughPortal(entry, exit, effectiveVx, effectiveVy, minExitSpeed);

    const exitClearance = 5.5;
    p.x = exit.worldX + nOut.x * exitClearance + tOut.x * clampedTangent;
    p.y = exit.worldY + nOut.y * exitClearance + tOut.y * clampedTangent;
    p.vx = outVel.x;
    p.vy = outVel.y;
    p.prevX = p.x - p.vx * (1 / 120);
    p.prevY = p.y - p.vy * (1 / 120);
    p.portalCooldownSec = 0.14;
    return true;
  }

  private resolveCircleAgainstRect(
    p: FluidParticle,
    left: number,
    right: number,
    top: number,
    bottom: number,
    radius: number,
    softFactor = 1.0,
    surfaceVx = 0,
    surfaceVy = 0,
  ): void {
    const closestX = Math.max(left, Math.min(right, p.x));
    const closestY = Math.max(top, Math.min(bottom, p.y));
    const dx = p.x - closestX;
    const dy = p.y - closestY;
    const dist2 = dx * dx + dy * dy;

    if (dist2 >= radius * radius) return;

    if (dist2 > 1e-4) {
      const dist = Math.sqrt(dist2);
      const nx = dx / dist;
      const ny = dy / dist;
      const pen = (radius - dist) * softFactor;
      p.x += nx * pen;
      p.y += ny * pen;
      const relVx = p.vx - surfaceVx;
      const relVy = p.vy - surfaceVy;
      const vn = relVx * nx + relVy * ny;
      if (vn < 0) {
        const bounce = softFactor >= 0.99 ? 1.18 : 0.65;
        p.vx -= bounce * vn * nx;
        p.vy -= bounce * vn * ny;
      }
      if (surfaceVx !== 0 || surfaceVy !== 0) {
        p.vx += (surfaceVx - p.vx) * 0.15;
        p.vy += (surfaceVy - p.vy) * 0.15;
      }
    } else {
      // Deep inside rect: eject toward nearest face.
      const penL = p.x - left;
      const penR = right - p.x;
      const penT = p.y - top;
      const penB = bottom - p.y;
      const minPen = Math.min(penL, penR, penT, penB);
      if (minPen === penT) {
        p.y = top - radius * softFactor;
        p.vy = Math.min(surfaceVy, p.vy);
      } else if (minPen === penB) {
        p.y = bottom + radius * softFactor;
        p.vy = Math.max(surfaceVy, p.vy);
      } else if (minPen === penL) {
        p.x = left - radius * softFactor;
        p.vx = Math.min(surfaceVx, p.vx);
      } else {
        p.x = right + radius * softFactor;
        p.vx = Math.max(surfaceVx, p.vx);
      }
    }
  }

  private resolvePortalsAndWalls(
    dt: number,
    grid: PortalTileGrid,
    pair: PortalPairState,
    gx: number,
    gy: number,
    solidRects?: readonly FluidSolidRect[],
    triangles?: readonly FluidTriangleSolid[],
    displacers?: readonly FluidDisplacerRect[],
  ): number {
    const invDt = 1 / dt;
    const ts = this.tileSize;
    const linked = isPortalPairLinked(pair);
    let crossedCount = 0;

    for (const p of this.particles) {
      if (!p.active) continue;

      // Update velocity from position-based relaxation.
      p.vx = Math.max(-MAX_PARTICLE_SPEED, Math.min(MAX_PARTICLE_SPEED, (p.x - p.prevX) * invDt));
      p.vy = Math.max(-MAX_PARTICLE_SPEED, Math.min(MAX_PARTICLE_SPEED, (p.y - p.prevY) * invDt));

      // Check linked spatial portals FIRST (including 1-tile tank backside drains!).
      if (linked && p.portalCooldownSec <= 0) {
        const drained =
          this.tryDrainParticleThroughPortal(p, grid, pair.blue!, pair.orange!, gx, gy) ||
          this.tryDrainParticleThroughPortal(p, grid, pair.orange!, pair.blue!, gx, gy);
        if (drained) {
          crossedCount += 1;
          continue;
        }

        // Fast midair droplet crossing a portal mouth.
        const crossing = checkPortalCrossing(
          pair,
          { x: p.x - 3, y: p.y - 3, width: 6, height: 6 },
          { x: p.vx, y: p.vy },
          185,
        );
        if (crossing) {
          p.x = crossing.x;
          p.y = crossing.y;
          p.vx = crossing.vx;
          p.vy = crossing.vy;
          p.prevX = p.x - p.vx * dt;
          p.prevY = p.y - p.vy * dt;
          p.portalCooldownSec = 0.14;
          crossedCount += 1;
          continue;
        }
      }

      // Clamp to room bounds.
      const pad = PARTICLE_WALL_RADIUS;
      if (p.x < pad) {
        p.x = pad;
        p.vx = Math.abs(p.vx) * 0.25;
      } else if (p.x > this.roomWidthPx - pad) {
        p.x = this.roomWidthPx - pad;
        p.vx = -Math.abs(p.vx) * 0.25;
      }
      if (p.y < pad) {
        p.y = pad;
        p.vy = Math.abs(p.vy) * 0.2;
      } else if (p.y > this.roomHeightPx - pad) {
        p.y = this.roomHeightPx - pad;
        p.vy = -Math.abs(p.vy) * 0.15;
        p.vx *= 0.94;
      }

      // Resolve against solid terrain tiles (Portal Walls stay solid so 1-tile tanks never leak!).
      const tx = Math.floor(p.x / ts);
      const ty = Math.floor(p.y / ts);
      const minTx = Math.max(0, tx - 1);
      const maxTx = Math.min(this.tileCols - 1, tx + 1);
      const minTy = Math.max(0, ty - 1);
      const maxTy = Math.min(this.tileRows - 1, ty + 1);

      for (let gty = minTy; gty <= maxTy; gty += 1) {
        for (let gtx = minTx; gtx <= maxTx; gtx += 1) {
          if (grid.getCell(gtx, gty) === 'empty') continue;
          this.resolveCircleAgainstRect(
            p,
            gtx * ts,
            (gtx + 1) * ts,
            gty * ts,
            (gty + 1) * ts,
            PARTICLE_WALL_RADIUS,
          );
        }
      }

      // Resolve against dynamic solid objects (closed doors, switch blocks, brick boxes, moving platforms, cages).
      if (solidRects && solidRects.length > 0) {
        for (const rect of solidRects) {
          if (
            p.x + PARTICLE_WALL_RADIUS < rect.left ||
            p.x - PARTICLE_WALL_RADIUS > rect.right ||
            p.y + PARTICLE_WALL_RADIUS < rect.top ||
            p.y - PARTICLE_WALL_RADIUS > rect.bottom
          ) {
            continue;
          }
          this.resolveCircleAgainstRect(
            p,
            rect.left,
            rect.right,
            rect.top,
            rect.bottom,
            PARTICLE_WALL_RADIUS,
            1.0,
            rect.vx ?? 0,
            rect.vy ?? 0,
          );
        }
      }

      // Resolve against diagonal triangle ramps using full particle radius so waterfalls cascade cleanly!
      if (triangles && triangles.length > 0) {
        for (const tri of triangles) {
          const minX = Math.min(tri.anchorX, tri.anchorX + tri.legX) - PARTICLE_WALL_RADIUS;
          const maxX = Math.max(tri.anchorX, tri.anchorX + tri.legX) + PARTICLE_WALL_RADIUS;
          const minY = Math.min(tri.anchorY, tri.anchorY + tri.legY) - PARTICLE_WALL_RADIUS;
          const maxY = Math.max(tri.anchorY, tri.anchorY + tri.legY) + PARTICLE_WALL_RADIUS;
          if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;

          let maxSigned = Number.NEGATIVE_INFINITY;
          let bestNx = 0;
          let bestNy = 0;
          for (const edge of triangleEdges(tri.anchorX, tri.anchorY, tri.legX, tri.legY)) {
            const signed = (p.x - edge.a.x) * edge.nx + (p.y - edge.a.y) * edge.ny;
            if (signed > maxSigned) {
              maxSigned = signed;
              bestNx = edge.nx;
              bestNy = edge.ny;
            }
          }
          if (maxSigned < PARTICLE_WALL_RADIUS) {
            const pen = PARTICLE_WALL_RADIUS - maxSigned;
            p.x += bestNx * pen;
            p.y += bestNy * pen;
            const vn = p.vx * bestNx + p.vy * bestNy;
            if (vn < 0) {
              p.vx -= 1.08 * vn * bestNx;
              p.vy -= 1.08 * vn * bestNy;
            }
          }
        }
      }

      // Soft Archimedes displacement around buoyant crates (raises water level gently without jamming).
      if (displacers && displacers.length > 0) {
        for (const disp of displacers) {
          if (
            p.x + 2 < disp.left ||
            p.x - 2 > disp.right ||
            p.y + 2 < disp.top ||
            p.y - 2 > disp.bottom
          ) {
            continue;
          }
          this.resolveCircleAgainstRect(
            p,
            disp.left + 2,
            disp.right - 2,
            disp.top + 2,
            disp.bottom - 2,
            2.2,
            0.38,
            disp.vx ?? 0,
            disp.vy ?? 0,
          );
        }
      }
    }

    return crossedCount;
  }
}
