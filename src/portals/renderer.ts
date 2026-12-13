import Phaser from 'phaser';
import {
  getNormalVector,
  isPortalPairLinked,
  type PortalColor,
  type PortalPairState,
  type SpatialPortal,
} from './model';

export interface PortalShotBeam {
  color: PortalColor;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  outcome: 'placed' | 'blocked' | 'fizzled' | 'no_fit' | 'miss';
  ageSec: number;
  durationSec: number;
}

export interface PortalWindowRenderContext {
  pair: PortalPairState;
  timeSec: number;
  /** Cached room terrain + backdrop canvas (640x352). */
  roomBackdropCanvas: HTMLCanvasElement;
  /** Live fluid surface canvas (scaled to room bounds). */
  fluidCanvas: HTMLCanvasElement | null;
  /** Callback to draw live dynamic objects (player, crates, ball, enemies, doors) into the portal view. */
  drawDynamicEntities: (ctx: CanvasRenderingContext2D) => void;
  /** Active shot beams / fizzle sparks. */
  beams: readonly PortalShotBeam[];
  /** Optional aim preview point when aiming the Portal Gun. */
  aimPreview?: {
    fromX: number;
    fromY: number;
    hitX: number;
    hitY: number;
    canPlace: boolean;
    color: PortalColor;
  } | null;
}

const PORTAL_COLORS: Record<
  PortalColor,
  { outer: string; mid: string; core: string; tint: string }
> = {
  blue: {
    outer: '#2688ff',
    mid: '#5ecbff',
    core: '#e8fbff',
    tint: 'rgba(46, 154, 255, 0.16)',
  },
  orange: {
    outer: '#ff6e1a',
    mid: '#ffa938',
    core: '#fff5d6',
    tint: 'rgba(255, 134, 42, 0.16)',
  },
};

/**
 * Renders Link-Loop-inspired "living wavy window" portals:
 * - Organic sine-perturbed circular/oval cutouts embedded into Portal Walls
 * - Dynamic bloom radius that expands smoothly when players/objects/water approach
 * - Live clipped & rotated view of the destination room, fluid, and entities inside each ring
 * - Multi-pass electric glowing perimeter + firing beam / fizzle feedback
 */
export class WavyPortalWindowRenderer {
  private readonly textureKey: string;
  private readonly canvasTexture: Phaser.Textures.CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly sprite: Phaser.GameObjects.Image;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly roomWidthPx: number,
    private readonly roomHeightPx: number,
    depth = 28,
    textureKey = '__spatial_portal_windows',
    originX = 0,
    originY = 0,
  ) {
    this.textureKey = textureKey;
    if (scene.textures.exists(this.textureKey)) {
      scene.textures.remove(this.textureKey);
    }
    const tex = scene.textures.createCanvas(this.textureKey, roomWidthPx, roomHeightPx);
    if (!tex) {
      throw new Error('Failed to create WavyPortalWindowRenderer CanvasTexture');
    }
    this.canvasTexture = tex;
    this.ctx = tex.getContext();
    this.sprite = scene.add
      .image(originX, originY, this.textureKey)
      .setOrigin(0, 0)
      .setDepth(depth);
  }

  setPosition(x: number, y: number): void {
    this.sprite.setPosition(x, y);
  }

  setVisible(visible: boolean): void {
    this.sprite.setVisible(visible);
  }

  private traceWavyPortalPath(
    ctx: CanvasRenderingContext2D,
    portal: SpatialPortal,
    timeSec: number,
  ): { centerX: number; centerY: number; radius: number } {
    const n = getNormalVector(portal.normal);
    const scale = Math.max(0.05, portal.openProgress);
    // Idle carved pocket (~18px) blooms outward into a dramatic ~72px living circular rift!
    const baseRadius = (18 + portal.bloom * 54) * scale;
    // Slight inward recess when small; centers right over the portal mouth as it blooms wide.
    const recess = (1 - portal.bloom) * 7;
    const centerX = portal.worldX - n.x * recess;
    const centerY = portal.worldY - n.y * recess;

    const segments = 48;
    const phaseSeed = portal.color === 'blue' ? 0 : 2.3;
    const wobbleAmp = 0.062 + portal.bloom * 0.025;

    ctx.beginPath();
    for (let i = 0; i <= segments; i += 1) {
      const theta = (i / segments) * Math.PI * 2;
      const harmonic =
        Math.sin(theta * 7 + timeSec * 4.4 + phaseSeed) * 0.55 +
        Math.sin(theta * 13 - timeSec * 6.1 + phaseSeed * 1.7) * 0.28 +
        Math.cos(theta * 4 + timeSec * 2.3 - phaseSeed) * 0.17;
      const r = baseRadius * (1 + harmonic * wobbleAmp);
      const px = centerX + Math.cos(theta) * r;
      const py = centerY + Math.sin(theta) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();

    return { centerX, centerY, radius: baseRadius };
  }

  private drawSinglePortalWindow(
    ctx: CanvasRenderingContext2D,
    entry: SpatialPortal,
    exit: SpatialPortal | null,
    input: PortalWindowRenderContext,
  ): void {
    const palette = PORTAL_COLORS[entry.color];
    const { centerX, centerY, radius } = this.traceWavyPortalPath(ctx, entry, input.timeSec);

    // 1. Clipped live destination view inside the wavy portal ring.
    ctx.save();
    ctx.clip();

    ctx.fillStyle = '#050914';
    ctx.fillRect(
      centerX - radius * 1.25,
      centerY - radius * 1.25,
      radius * 2.5,
      radius * 2.5,
    );

    if (exit) {
      // Keep the living window right-side-up (like Link Loop) so pixel art never flips upside-down.
      ctx.save();
      ctx.translate(entry.worldX - exit.worldX, entry.worldY - exit.worldY);

      ctx.drawImage(input.roomBackdropCanvas, 0, 0, this.roomWidthPx, this.roomHeightPx);
      if (input.fluidCanvas) {
        ctx.drawImage(input.fluidCanvas, 0, 0, this.roomWidthPx, this.roomHeightPx);
      }
      input.drawDynamicEntities(ctx);

      ctx.restore();
    } else {
      // Unlinked single portal: swirling dark-energy cavity waiting for its twin.
      const swirl = ctx.createRadialGradient(
        centerX,
        centerY,
        radius * 0.1,
        centerX,
        centerY,
        radius * 1.05,
      );
      swirl.addColorStop(0, '#070b14');
      swirl.addColorStop(0.72, '#101d34');
      swirl.addColorStop(1, palette.outer);
      ctx.fillStyle = swirl;
      ctx.fillRect(centerX - radius, centerY - radius, radius * 2, radius * 2);
    }

    // Subtle colored rift vignette near perimeter so the portal edge pops cleanly.
    const rimWash = ctx.createRadialGradient(
      centerX,
      centerY,
      radius * 0.55,
      centerX,
      centerY,
      radius * 1.08,
    );
    rimWash.addColorStop(0, 'rgba(0, 0, 0, 0)');
    rimWash.addColorStop(1, palette.tint);
    ctx.fillStyle = rimWash;
    ctx.fillRect(centerX - radius * 1.15, centerY - radius * 1.15, radius * 2.3, radius * 2.3);
    ctx.restore();

    // 2. Multi-pass electric glowing wavy perimeter + subtle chromatic fringe & orbiting sparks.
    ctx.save();
    this.traceWavyPortalPath(ctx, entry, input.timeSec);
    ctx.lineJoin = 'round';

    ctx.strokeStyle = palette.outer;
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = 11;
    ctx.stroke();

    ctx.strokeStyle = palette.mid;
    ctx.globalAlpha = 0.88;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.strokeStyle = palette.core;
    ctx.globalAlpha = 0.98;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Subtle RGB chromatic halo + orbiting micro-sparks around active wavy rifts.
    if (entry.bloom > 0.25) {
      const chromaAlpha = Math.min(0.45, (entry.bloom - 0.25) * 0.55);
      ctx.globalAlpha = chromaAlpha;
      ctx.strokeStyle = entry.color === 'blue' ? '#ff46be' : '#38f6ff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(centerX - 1.5, centerY, radius * 1.04, 0, Math.PI * 2);
      ctx.stroke();
    }

    const sparkCount = 6;
    const seed = entry.color === 'blue' ? 0 : 1.9;
    for (let i = 0; i < sparkCount; i += 1) {
      const theta = input.timeSec * (entry.color === 'blue' ? 1.8 : -1.8) + (i / sparkCount) * Math.PI * 2 + seed;
      const orbitR = radius * (1.06 + 0.1 * Math.sin(input.timeSec * 4.5 + i * 2.1));
      const sx = centerX + Math.cos(theta) * orbitR;
      const sy = centerY + Math.sin(theta) * orbitR;
      ctx.fillStyle = i % 2 === 0 ? palette.core : palette.mid;
      ctx.globalAlpha = 0.48 + 0.45 * Math.sin(input.timeSec * 7 + i * 1.7);
      ctx.fillRect(Math.round(sx), Math.round(sy), 2, 2);
    }
    ctx.restore();

    // 3. Small directional chevron tick at the mouth center so exit direction reads instantly.
    const n = getNormalVector(entry.normal);
    ctx.save();
    ctx.translate(entry.worldX + n.x * 5, entry.worldY + n.y * 5);
    ctx.rotate(Math.atan2(n.y, n.x));
    ctx.fillStyle = palette.core;
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.moveTo(4, 0);
    ctx.lineTo(-2, -3);
    ctx.lineTo(-2, 3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawAimPreviewAndBeams(ctx: CanvasRenderingContext2D, input: PortalWindowRenderContext): void {
    // Subtle dotted laser sightline when player holds the Portal Gun.
    if (input.aimPreview) {
      const aim = input.aimPreview;
      const palette = PORTAL_COLORS[aim.color];
      ctx.save();
      ctx.strokeStyle = aim.canPlace ? palette.mid : 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = aim.canPlace ? 1.5 : 1;
      ctx.setLineDash([4, 5]);
      ctx.globalAlpha = aim.canPlace ? 0.55 : 0.35;
      ctx.beginPath();
      ctx.moveTo(aim.fromX, aim.fromY);
      ctx.lineTo(aim.hitX, aim.hitY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Reticle dot at raycast impact point.
      ctx.fillStyle = aim.canPlace ? palette.core : '#ff6b6b';
      ctx.globalAlpha = aim.canPlace ? 0.92 : 0.65;
      ctx.beginPath();
      ctx.arc(aim.hitX, aim.hitY, aim.canPlace ? 3.5 : 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Active portal shot trails + fizzle bursts.
    for (const beam of input.beams) {
      const t = Math.min(1, beam.ageSec / beam.durationSec);
      const alpha = 1 - t;
      const palette = PORTAL_COLORS[beam.color];

      ctx.save();
      ctx.strokeStyle = beam.outcome === 'placed' ? palette.mid : '#ff6b6b';
      ctx.lineWidth = (1 - t) * 4.5 + 1;
      ctx.globalAlpha = alpha * 0.85;
      ctx.beginPath();
      ctx.moveTo(beam.fromX, beam.fromY);
      ctx.lineTo(beam.toX, beam.toY);
      ctx.stroke();

      // Impact ring / sparks.
      const ringRadius = 4 + t * (beam.outcome === 'placed' ? 20 : 14);
      ctx.strokeStyle = beam.outcome === 'placed' ? palette.core : '#ffae66';
      ctx.lineWidth = 2 * alpha;
      ctx.beginPath();
      ctx.arc(beam.toX, beam.toY, ringRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  render(input: PortalWindowRenderContext): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.roomWidthPx, this.roomHeightPx);

    this.drawAimPreviewAndBeams(ctx, input);

    const linked = isPortalPairLinked(input.pair);
    if (input.pair.blue) {
      this.drawSinglePortalWindow(
        ctx,
        input.pair.blue,
        linked ? input.pair.orange : null,
        input,
      );
    }
    if (input.pair.orange) {
      this.drawSinglePortalWindow(
        ctx,
        input.pair.orange,
        linked ? input.pair.blue : null,
        input,
      );
    }

    this.canvasTexture.refresh();
  }

  destroy(): void {
    this.sprite.destroy();
    if (this.scene.textures.exists(this.textureKey)) {
      this.scene.textures.remove(this.textureKey);
    }
  }
}
