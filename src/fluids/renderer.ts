import Phaser from 'phaser';
import {
  FLUID_ACID,
  FLUID_LAVA,
  FLUID_PALETTES,
  FLUID_WATER,
  type NonEmptyFluidType,
} from './model';
import type { PortalTileGrid } from '../portals/model';
import type { FluidSimulation } from './sim';

const FIELD_WIDTH = 320;
const FIELD_HEIGHT = 176;
const KERNEL_RADIUS = 10; // ~20px visual metaball radius in 640px room at crisp 2x sub-tile resolution!
const KERNEL_SIZE = KERNEL_RADIUS * 2 + 1;

function packAbgr(r: number, g: number, b: number, a: number): number {
  return ((a & 0xff) << 24) | ((b & 0xff) << 16) | ((g & 0xff) << 8) | (r & 0xff);
}

/**
 * True 2D metaball silhouette renderer for Water, Toxic Acid, and Lava particles.
 * Stamps smooth radial falloff kernels into per-fluid scalar fields, then applies a
 * crisp alpha-threshold contour pass with:
 * - Chunky glowing liquid silhouette outline (like Link Loop / PixelJunk Shooter)
 * - Glossy top-left specular highlights along waves and waterfall arcs
 * - Animated internal wave caustics inside deep pools
 * - Soft translucent outer glow halo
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
  private readonly kernel = new Float32Array(KERNEL_SIZE * KERNEL_SIZE);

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

  render(timeSec: number, solidGrid?: PortalTileGrid | null): void {
    if (this.sim.getActiveParticleCount() === 0) {
      this.pixels32.fill(0);
      this.ctx.putImageData(this.imageData, 0, 0);
      this.canvasTexture.refresh();
      return;
    }

    this.waterField.fill(0);
    this.acidField.fill(0);
    this.lavaField.fill(0);

    const scaleX = FIELD_WIDTH / this.sim.roomWidthPx;
    const scaleY = FIELD_HEIGHT / this.sim.roomHeightPx;
    const kernel = this.kernel;

    // Track bounding box of active particles so empty room space costs ~0 CPU!
    let minFx = FIELD_WIDTH - 1;
    let maxFx = 0;
    let minFy = FIELD_HEIGHT - 1;
    let maxFy = 0;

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
          }
        }
      }
    }

    this.pixels32.fill(0);
    const waterF = this.waterField;
    const acidF = this.acidField;
    const lavaF = this.lavaField;
    const pixels = this.pixels32;

    const palWater = FLUID_PALETTES[FLUID_WATER];
    const palAcid = FLUID_PALETTES[FLUID_ACID];
    const palLava = FLUID_PALETTES[FLUID_LAVA];

    const invScaleX = this.sim.roomWidthPx / FIELD_WIDTH;
    const invScaleY = this.sim.roomHeightPx / FIELD_HEIGHT;
    const tileSize = this.sim.tileSize;

    // Metaball silhouette + glossy directional specular + animated internal caustic pass.
    for (let fy = minFy; fy <= maxFy; fy += 1) {
      const row = fy * FIELD_WIDTH;
      const prevRow = Math.max(0, fy - 1) * FIELD_WIDTH;
      const tileY = solidGrid ? Math.floor(((fy + 0.5) * invScaleY) / tileSize) : -1;
      for (let fx = minFx; fx <= maxFx; fx += 1) {
        if (solidGrid) {
          const tileX = Math.floor(((fx + 0.5) * invScaleX) / tileSize);
          if (solidGrid.getCell(tileX, tileY) !== 'empty') continue;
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
          const haloAlpha = Math.round(((val - 0.28) / 0.16) * 70);
          pixels[idx] = packAbgr(pal.glow.r, pal.glow.g, pal.glow.b, haloAlpha);
          continue;
        }

        if (val < 0.68) {
          // Crisp chunky glowing contour outline wrapping every wave, pool, and waterfall!
          pixels[idx] = packAbgr(pal.rim.r, pal.rim.g, pal.rim.b, 245);
          continue;
        }

        // Top-left directional gradient highlights crests & waterfall curves!
        const tlVal = activeField[prevRow + Math.max(0, fx - 1)];
        const slope = val - tlVal;
        if (slope > 0.14 && val < 1.15) {
          pixels[idx] = packAbgr(pal.specular.r, pal.specular.g, pal.specular.b, 240);
          continue;
        }

        // Deep glossy body with animated wave caustics.
        const caustic = Math.sin(fx * 0.22 + fy * 0.14 - timeSec * 4.4);
        if (val > 1.25) {
          const boost = caustic > 0.65 ? 24 : 0;
          pixels[idx] = packAbgr(
            Math.min(255, pal.deep.r + boost),
            Math.min(255, pal.deep.g + boost),
            Math.min(255, pal.deep.b + boost),
            228,
          );
        } else {
          const boost = caustic > 0.72 ? 28 : 0;
          pixels[idx] = packAbgr(
            Math.min(255, pal.body.r + boost),
            Math.min(255, pal.body.g + boost),
            Math.min(255, pal.body.b + boost),
            218,
          );
        }
      }
    }

    this.ctx.putImageData(this.imageData, 0, 0);
    this.canvasTexture.refresh();
  }

  destroy(): void {
    this.sprite.destroy();
    if (this.scene.textures.exists(this.textureKey)) {
      this.scene.textures.remove(this.textureKey);
    }
  }
}
