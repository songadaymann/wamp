import Phaser from 'phaser';
import { pointInTriangle, triangleVertices } from '../config/trianglePiece';
import {
  FLUID_ACID,
  FLUID_LAVA,
  FLUID_PALETTES,
  FLUID_WATER,
  type FluidSolidRect,
  type FluidTriangleSolid,
  type NonEmptyFluidType,
} from './model';
import type { PortalTileGrid } from '../portals/model';
import type { FluidSimulation } from './sim';

const FIELD_WIDTH = 320;
const FIELD_HEIGHT = 176;
const KERNEL_RADIUS = 10; // ~20px visual metaball radius in 640px room at crisp 2x sub-tile resolution!
const KERNEL_SIZE = KERNEL_RADIUS * 2 + 1;

export interface FluidVibeRenderOptions {
  /** Room backdrop canvas (640x352) used for inverted water reflections & waterfall refraction. */
  backdropCanvas?: HTMLCanvasElement | null;
  /** 0..1 reflection strength from Tether Vibe settings. */
  reflectionStrength: number;
  /** 0..1 electric waterline + waterfall shimmer/refraction strength. */
  waterlineStrength: number;
}

export interface FluidLightCluster {
  x: number;
  y: number;
  radius: number;
  color: number;
  kind: 'water' | 'acid' | 'lava';
}

export interface FluidWaterfallImpact {
  x: number;
  y: number;
  kind: 'water' | 'acid' | 'lava';
}

function packAbgr(r: number, g: number, b: number, a: number): number {
  return ((a & 0xff) << 24) | ((b & 0xff) << 16) | ((g & 0xff) << 8) | (r & 0xff);
}

/**
 * True 2D metaball silhouette renderer for Water, Toxic Acid, and Lava particles.
 * Stamps smooth radial falloff kernels into per-fluid scalar fields, then applies a
 * crisp alpha-threshold contour pass with:
 * - Tether-inspired inverted wave-rippled room reflections inside settled pools
 * - Refractive cascading waterfall streaks when fluid falls through portals or ledges
 * - Razor-thin electric top waterline highlight + glossy top-left specular
 * - Animated internal wave caustics + soft translucent outer glow halo
 */
export class FluidCanvasRenderer {
  private readonly textureKey: string;
  private readonly canvasTexture: Phaser.Textures.CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly imageData: ImageData;
  private readonly pixels32: Uint32Array;
  private readonly sprite: Phaser.GameObjects.Image;

  private readonly waterField = new Float32Array(FIELD_WIDTH * FIELD_HEIGHT);
  private readonly acidField = new Float32Array(FIELD_WIDTH * FIELD_HEIGHT);
  private readonly lavaField = new Float32Array(FIELD_WIDTH * FIELD_HEIGHT);
  private readonly waterfallField = new Float32Array(FIELD_WIDTH * FIELD_HEIGHT);
  private readonly columnSurfaceFy = new Int16Array(FIELD_WIDTH);
  private readonly kernel = new Float32Array(KERNEL_SIZE * KERNEL_SIZE);

  private backdropCacheCanvas: HTMLCanvasElement | null = null;
  private backdropCacheCtx: CanvasRenderingContext2D | null = null;
  private backdropSourceRef: HTMLCanvasElement | null = null;
  private backdropPixels32: Uint32Array | null = null;

  private readonly lightClusters: FluidLightCluster[] = [];
  private readonly waterfallImpacts: FluidWaterfallImpact[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly sim: FluidSimulation,
    depth = 18,
    textureKey = '__spatial_fluid_metaball',
    originX = 0,
    originY = 0,
  ) {
    this.textureKey = textureKey;

    // Precompute smooth quartic radial metaball falloff kernel (1 - r^2)^2.
    for (let ky = -KERNEL_RADIUS; ky <= KERNEL_RADIUS; ky += 1) {
      for (let kx = -KERNEL_RADIUS; kx <= KERNEL_RADIUS; kx += 1) {
        const dist2 = (kx * kx + ky * ky) / (KERNEL_RADIUS * KERNEL_RADIUS);
        const w = dist2 < 1 ? (1 - dist2) * (1 - dist2) : 0;
        this.kernel[(ky + KERNEL_RADIUS) * KERNEL_SIZE + (kx + KERNEL_RADIUS)] = w;
      }
    }

    if (scene.textures.exists(this.textureKey)) {
      scene.textures.remove(this.textureKey);
    }
    const tex = scene.textures.createCanvas(this.textureKey, FIELD_WIDTH, FIELD_HEIGHT);
    if (!tex) {
      throw new Error('Failed to create FluidCanvasRenderer CanvasTexture');
    }
    this.canvasTexture = tex;
    this.ctx = tex.getContext();
    this.imageData = this.ctx.createImageData(FIELD_WIDTH, FIELD_HEIGHT);
    this.pixels32 = new Uint32Array(this.imageData.data.buffer);

    this.sprite = scene.add
      .image(originX, originY, this.textureKey)
      .setOrigin(0, 0)
      .setDisplaySize(sim.roomWidthPx, sim.roomHeightPx)
      .setDepth(depth);
  }

  setPosition(x: number, y: number): void {
    this.sprite.setPosition(x, y);
  }

  setVisible(visible: boolean): void {
    this.sprite.setVisible(visible);
  }

  getCanvas(): HTMLCanvasElement {
    return this.canvasTexture.getSourceImage() as HTMLCanvasElement;
  }

  getLightClusters(): readonly FluidLightCluster[] {
    return this.lightClusters;
  }

  getWaterfallImpacts(): readonly FluidWaterfallImpact[] {
    return this.waterfallImpacts;
  }

  private ensureBackdropSample(backdropCanvas: HTMLCanvasElement | null | undefined): Uint32Array | null {
    if (!backdropCanvas || typeof document === 'undefined') return null;
    if (this.backdropSourceRef === backdropCanvas && this.backdropPixels32) {
      return this.backdropPixels32;
    }
    if (!this.backdropCacheCanvas) {
      this.backdropCacheCanvas = document.createElement('canvas');
      this.backdropCacheCanvas.width = FIELD_WIDTH;
      this.backdropCacheCanvas.height = FIELD_HEIGHT;
      this.backdropCacheCtx = this.backdropCacheCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!this.backdropCacheCtx) return null;
    this.backdropCacheCtx.clearRect(0, 0, FIELD_WIDTH, FIELD_HEIGHT);
    this.backdropCacheCtx.drawImage(backdropCanvas, 0, 0, FIELD_WIDTH, FIELD_HEIGHT);
    const img = this.backdropCacheCtx.getImageData(0, 0, FIELD_WIDTH, FIELD_HEIGHT);
    this.backdropPixels32 = new Uint32Array(img.data.buffer);
    this.backdropSourceRef = backdropCanvas;
    return this.backdropPixels32;
  }

  render(
    timeSec: number,
    solidGrid?: PortalTileGrid | null,
    vibe?: FluidVibeRenderOptions | null,
    solidRects?: readonly FluidSolidRect[],
    triangles?: readonly FluidTriangleSolid[],
  ): void {
    this.lightClusters.length = 0;
    this.waterfallImpacts.length = 0;

    if (this.sim.getActiveParticleCount() === 0) {
      this.pixels32.fill(0);
      this.ctx.putImageData(this.imageData, 0, 0);
      this.canvasTexture.refresh();
      return;
    }

    this.waterField.fill(0);
    this.acidField.fill(0);
    this.lavaField.fill(0);
    this.waterfallField.fill(0);
    this.columnSurfaceFy.fill(-1);

    const scaleX = FIELD_WIDTH / this.sim.roomWidthPx;
    const scaleY = FIELD_HEIGHT / this.sim.roomHeightPx;
    const kernel = this.kernel;

    // Track bounding box & per-type centroids for dynamic fluid light spill!
    let minFx = FIELD_WIDTH - 1;
    let maxFx = 0;
    let minFy = FIELD_HEIGHT - 1;
    let maxFy = 0;

    let wSumX = 0, wSumY = 0, wCount = 0;
    let aSumX = 0, aSumY = 0, aCount = 0;
    let lSumX = 0, lSumY = 0, lCount = 0;

    const waterlineStrength = vibe?.waterlineStrength ?? 0;
    const reflectionStrength = vibe?.reflectionStrength ?? 0;

    for (const p of this.sim.particles) {
      if (!p.active) continue;
      const cx = Math.round(p.x * scaleX);
      const cy = Math.round(p.y * scaleY);
      const field =
        p.type === FLUID_WATER
          ? this.waterField
          : p.type === FLUID_ACID
            ? this.acidField
            : this.lavaField;

      if (p.type === FLUID_WATER) {
        wSumX += p.x;
        wSumY += p.y;
        wCount += 1;
      } else if (p.type === FLUID_ACID) {
        aSumX += p.x;
        aSumY += p.y;
        aCount += 1;
      } else {
        lSumX += p.x;
        lSumY += p.y;
        lCount += 1;
      }

      const isFalling = p.vy > 115;
      if (isFalling && this.waterfallImpacts.length < 3 && p.vy > 185) {
        // Detect fast falling fluid nearing a settled surface or floor for splash mist/glints!
        const belowTy = Math.floor((p.y + 10) / this.sim.tileSize);
        const tileX = Math.floor(p.x / this.sim.tileSize);
        const hittingSolid = solidGrid ? solidGrid.getCell(tileX, belowTy) !== 'empty' : false;
        const sampleBelow =
          !hittingSolid && cy + 4 < FIELD_HEIGHT && cx >= 0 && cx < FIELD_WIDTH
            ? field[(cy + 4) * FIELD_WIDTH + cx] > 0.75
            : false;
        if (hittingSolid || sampleBelow) {
          this.waterfallImpacts.push({
            x: p.x,
            y: p.y + 4,
            kind: p.type === FLUID_WATER ? 'water' : p.type === FLUID_ACID ? 'acid' : 'lava',
          });
        }
      }

      const x0 = Math.max(0, cx - KERNEL_RADIUS);
      const x1 = Math.min(FIELD_WIDTH - 1, cx + KERNEL_RADIUS);
      const y0 = Math.max(0, cy - KERNEL_RADIUS);
      const y1 = Math.min(FIELD_HEIGHT - 1, cy + KERNEL_RADIUS);
      if (x0 < minFx) minFx = x0;
      if (x1 > maxFx) maxFx = x1;
      if (y0 < minFy) minFy = y0;
      if (y1 > maxFy) maxFy = y1;

      for (let fy = y0; fy <= y1; fy += 1) {
        const kRow = (fy - cy + KERNEL_RADIUS) * KERNEL_SIZE;
        const fRow = fy * FIELD_WIDTH;
        for (let fx = x0; fx <= x1; fx += 1) {
          const w = kernel[kRow + (fx - cx + KERNEL_RADIUS)];
          if (w > 0) {
            field[fRow + fx] += w;
            if (isFalling && waterlineStrength > 0.01) {
              this.waterfallField[fRow + fx] += w;
            }
          }
        }
      }
    }

    if (wCount > 0) {
      this.lightClusters.push({
        x: wSumX / wCount,
        y: wSumY / wCount,
        radius: Math.min(115, 42 + Math.sqrt(wCount) * 7),
        color: 0x32ccff,
        kind: 'water',
      });
    }
    if (aCount > 0) {
      this.lightClusters.push({
        x: aSumX / aCount,
        y: aSumY / aCount,
        radius: Math.min(115, 42 + Math.sqrt(aCount) * 7),
        color: 0x5ce858,
        kind: 'acid',
      });
    }
    if (lCount > 0) {
      this.lightClusters.push({
        x: lSumX / lCount,
        y: lSumY / lCount,
        radius: Math.min(125, 48 + Math.sqrt(lCount) * 7.5),
        color: 0xff6a26,
        kind: 'lava',
      });
    }

    this.pixels32.fill(0);
    const waterF = this.waterField;
    const acidF = this.acidField;
    const lavaF = this.lavaField;
    const fallF = this.waterfallField;
    const pixels = this.pixels32;
    const surfaceFy = this.columnSurfaceFy;

    const backdropPx =
      reflectionStrength > 0.01 || waterlineStrength > 0.01
        ? this.ensureBackdropSample(vibe?.backdropCanvas)
        : null;

    const palWater = FLUID_PALETTES[FLUID_WATER];
    const palAcid = FLUID_PALETTES[FLUID_ACID];
    const palLava = FLUID_PALETTES[FLUID_LAVA];

    const invScaleX = this.sim.roomWidthPx / FIELD_WIDTH;
    const invScaleY = this.sim.roomHeightPx / FIELD_HEIGHT;
    const tileSize = this.sim.tileSize;
    const hasRects = Boolean(solidRects && solidRects.length > 0);
    const triVerts =
      triangles && triangles.length > 0
        ? triangles.map((t) => triangleVertices(t.anchorX, t.anchorY, t.legX, t.legY))
        : null;

    // Metaball silhouette + Tether inverted reflections + waterfall refraction + electric waterline!
    for (let fy = minFy; fy <= maxFy; fy += 1) {
      const row = fy * FIELD_WIDTH;
      const prevRow = Math.max(0, fy - 1) * FIELD_WIDTH;
      const worldY = (fy + 0.5) * invScaleY;
      const tileY = solidGrid ? Math.floor(worldY / tileSize) : -1;
      const rippleShift = Math.round(Math.sin(fy * 0.42 - timeSec * 4.8) * 2.2);

      for (let fx = minFx; fx <= maxFx; fx += 1) {
        const worldX = (fx + 0.5) * invScaleX;
        if (solidGrid) {
          const tileX = Math.floor(worldX / tileSize);
          if (solidGrid.getCell(tileX, tileY) !== 'empty') continue;
        }
        if (hasRects) {
          let insideRect = false;
          for (const rect of solidRects!) {
            if (worldX >= rect.left && worldX <= rect.right && worldY >= rect.top && worldY <= rect.bottom) {
              insideRect = true;
              break;
            }
          }
          if (insideRect) continue;
        }
        if (triVerts) {
          let insideTri = false;
          for (const tri of triVerts) {
            if (pointInTriangle({ x: worldX, y: worldY }, tri.rightAngle, tri.horizontal, tri.vertical)) {
              insideTri = true;
              break;
            }
          }
          if (insideTri) continue;
        }
        const idx = row + fx;
        const wf = waterF[idx];
        const af = acidF[idx];
        const lf = lavaF[idx];

        let val = wf;
        let domType: NonEmptyFluidType = FLUID_WATER;
        let activeField = waterF;
        if (af > val) {
          val = af;
          domType = FLUID_ACID;
          activeField = acidF;
        }
        if (lf > val) {
          val = lf;
          domType = FLUID_LAVA;
          activeField = lavaF;
        }

        if (val < 0.28) continue;

        const pal =
          domType === FLUID_WATER ? palWater : domType === FLUID_ACID ? palAcid : palLava;

        if (val < 0.44) {
          // Soft luminous halo around liquid blobs & splashes.
          const haloAlpha = Math.round(((val - 0.28) / 0.16) * (70 + waterlineStrength * 28));
          pixels[idx] = packAbgr(pal.glow.r, pal.glow.g, pal.glow.b, haloAlpha);
          continue;
        }

        const aboveVal = activeField[prevRow + fx];
        const isTopSurface = aboveVal < 0.44;
        if (isTopSurface && surfaceFy[fx] < 0) {
          surfaceFy[fx] = fy;
        }

        if (val < 0.68) {
          // Razor-bright electric Tether waterline along air-facing tops!
          if (isTopSurface && waterlineStrength > 0.01) {
            const boost = Math.round(46 * waterlineStrength);
            pixels[idx] = packAbgr(
              Math.min(255, pal.specular.r + boost),
              Math.min(255, pal.specular.g + boost),
              Math.min(255, pal.specular.b + boost),
              255,
            );
          } else {
            pixels[idx] = packAbgr(pal.rim.r, pal.rim.g, pal.rim.b, 245);
          }
          continue;
        }

        // Top-left directional gradient highlights crests & waterfall curves!
        const tlVal = activeField[prevRow + Math.max(0, fx - 1)];
        const slope = val - tlVal;
        if (slope > 0.14 && val < 1.15) {
          pixels[idx] = packAbgr(pal.specular.r, pal.specular.g, pal.specular.b, 242);
          continue;
        }

        // Base deep/body pixel color + animated wave caustics.
        const caustic = Math.sin(fx * 0.22 + fy * 0.14 - timeSec * 4.4);
        const deep = val > 1.25;
        const boost = deep ? (caustic > 0.65 ? 24 : 0) : caustic > 0.72 ? 28 : 0;
        let r = Math.min(255, (deep ? pal.deep.r : pal.body.r) + boost);
        let g = Math.min(255, (deep ? pal.deep.g : pal.body.g) + boost);
        let b = Math.min(255, (deep ? pal.deep.b : pal.body.b) + boost);
        let a = deep ? 228 : 216;

        // Tether foreground waterfall refraction + shimmering vertical glyph-rhythm streaks!
        const isWaterfall = fallF[idx] > 0.32 && waterlineStrength > 0.01;
        if (isWaterfall) {
          if (backdropPx) {
            const refractX = Math.max(0, Math.min(FIELD_WIDTH - 1, fx + rippleShift));
            const bgPx = backdropPx[row + refractX];
            const bgA = (bgPx >>> 24) & 0xff;
            if (bgA > 20) {
              const bgR = bgPx & 0xff;
              const bgG = (bgPx >>> 8) & 0xff;
              const bgB = (bgPx >>> 16) & 0xff;
              const refractMix = 0.34 * waterlineStrength;
              r = Math.round(r * (1 - refractMix) + bgR * refractMix);
              g = Math.round(g * (1 - refractMix) + bgG * refractMix);
              b = Math.round(b * (1 - refractMix) + bgB * refractMix);
            }
          }
          // Vertical cascading electric shimmer dashes (Tether waterfall rhythm!)
          const streakPhase = Math.sin(fx * 1.45) * 0.6 + Math.sin(fy * 0.38 - timeSec * 16.5 + fx * 0.7) * 0.4;
          if (streakPhase > 0.62) {
            const glowMix = 0.55 * waterlineStrength;
            r = Math.min(255, Math.round(r + (pal.specular.r - r) * glowMix));
            g = Math.min(255, Math.round(g + (pal.specular.g - g) * glowMix));
            b = Math.min(255, Math.round(b + (pal.specular.b - b) * glowMix));
            a = 242;
          }
        } else if (backdropPx && reflectionStrength > 0.01) {
          // Real-time inverted wave-rippled reflection of room tiles/portals inside pools!
          const topFy = surfaceFy[fx];
          if (topFy >= 0) {
            const depthPx = fy - topFy;
            if (depthPx >= 1 && depthPx < 48) {
              const srcFy = topFy - depthPx;
              if (srcFy >= 0) {
                const srcFx = Math.max(0, Math.min(FIELD_WIDTH - 1, fx + rippleShift));
                const refPx = backdropPx[srcFy * FIELD_WIDTH + srcFx];
                const refA = (refPx >>> 24) & 0xff;
                if (refA > 24) {
                  const refR = refPx & 0xff;
                  const refG = (refPx >>> 8) & 0xff;
                  const refB = (refPx >>> 16) & 0xff;
                  const falloff = 1 - depthPx / 48;
                  const mix = (0.14 + 0.36 * falloff * falloff) * reflectionStrength;
                  // Deepen the pool slightly so bright reflections pop like Tether!
                  r = Math.round(r * (0.82 - 0.1 * reflectionStrength) + refR * mix);
                  g = Math.round(g * (0.85 - 0.08 * reflectionStrength) + refG * mix);
                  b = Math.round(b * (0.9 - 0.05 * reflectionStrength) + refB * mix);
                }
              }
            }
          }
        }

        pixels[idx] = packAbgr(Math.min(255, r), Math.min(255, g), Math.min(255, b), a);
      }
    }

    this.ctx.putImageData(this.imageData, 0, 0);
    this.canvasTexture.refresh();
  }

  destroy(): void {
    this.sprite.destroy();
    this.backdropCacheCanvas = null;
    this.backdropCacheCtx = null;
    this.backdropSourceRef = null;
    this.backdropPixels32 = null;
    if (this.scene.textures.exists(this.textureKey)) {
      this.scene.textures.remove(this.textureKey);
    }
  }
}
