import Phaser from 'phaser';
import {
  DEFAULT_ROOM_LIGHTING_DARKNESS,
  DEFAULT_ROOM_LIGHTING_RADIUS,
  cloneRoomLightingSettings,
  roomLightingUsesDynamicOverlay,
  type RoomLightingEmitter,
  type RoomLightingSettings,
} from './model';
import {
  resolvePlayerAuraDarkAmbientAlpha,
  resolvePlayerAuraDarkAuraDiameter,
} from './presets';
import { RETRO_COLORS } from '../visuals/starfield';
import { addStaticCanvasTexture } from '../visuals/staticCanvasTexture';
import { getDevicePerformanceMode } from '../performance/devicePerformanceMode';
import { prefersReducedMotion } from '../ui/reducedMotion';
import { resolveBiomeDarkTint } from './biomeTint';

const ROOM_LIGHT_TEXTURE_SIZE = 256;
const ROOM_LIGHT_AURA_TEXTURE_KEY = `__room_light_aura_${ROOM_LIGHT_TEXTURE_SIZE}`;
const ROOM_LIGHT_GLOW_TEXTURE_KEY = `__room_light_glow_${ROOM_LIGHT_TEXTURE_SIZE}`;
const MAX_TRANSIENT_LIGHT_FLASHES = 8;

export interface TransientLightFlashOptions {
  radius: number;
  color: number;
  alpha?: number;
  durationMs?: number;
}

interface ActiveTransientLightFlash {
  x: number;
  y: number;
  radius: number;
  color: number;
  alpha: number;
  startedAt: number;
  durationMs: number;
}

export interface RoomLightingBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RoomLightingFrameDebugCounts {
  playerGhostEmitterCount: number;
  staticObjectEmitterCount: number;
  staticTileEmitterCount: number;
}

export interface RoomLightingFrameInput {
  roomId: string | null;
  bounds: RoomLightingBounds | null;
  lighting: RoomLightingSettings | null | undefined;
  emitters: RoomLightingEmitter[];
  ambientBounds?: RoomLightingBounds[];
  debugCounts?: Partial<RoomLightingFrameDebugCounts>;
  backgroundId?: string | null;
  beatPulse?: number;
}

export interface RoomLightingDebugState {
  mode: RoomLightingSettings['mode'];
  darkness: number;
  radius: number;
  rendererPath: 'off' | 'webgl' | 'canvas-disabled';
  activeRoomId: string | null;
  emitterCount: number;
  playerGhostEmitterCount: number;
  staticObjectEmitterCount: number;
  staticTileEmitterCount: number;
  glowEmitterCount: number;
  ambientOverlayCount: number;
  fallbackReason: string | null;
}

interface ResolvedEmitterState {
  revealRadiusPx: number;
  glowRadiusPx: number;
  glowAlpha: number;
}

interface RoomLightingControllerOptions {
  scene: Phaser.Scene;
  overlayDepth: number;
}

export class RoomLightingController {
  private overlay: Phaser.GameObjects.RenderTexture | null = null;
  private glowOverlay: Phaser.GameObjects.RenderTexture | null = null;
  private auraStamp: Phaser.GameObjects.Image | null = null;
  private glowStamp: Phaser.GameObjects.Image | null = null;
  // Whether the glow texture holds anything; an empty one needs no clear and no draw (F011).
  private glowOverlayHasGlows = false;
  private ambientOverlays: Phaser.GameObjects.Rectangle[] = [];
  private transientFlashes: ActiveTransientLightFlash[] = [];
  private debugState: RoomLightingDebugState = {
    mode: 'off',
    darkness: DEFAULT_ROOM_LIGHTING_DARKNESS,
    radius: DEFAULT_ROOM_LIGHTING_RADIUS,
    rendererPath: 'off',
    activeRoomId: null,
    emitterCount: 0,
    playerGhostEmitterCount: 0,
    staticObjectEmitterCount: 0,
    staticTileEmitterCount: 0,
    glowEmitterCount: 0,
    ambientOverlayCount: 0,
    fallbackReason: null,
  };

  constructor(private readonly options: RoomLightingControllerOptions) {}

  triggerFlash(x: number, y: number, opts: TransientLightFlashOptions): void {
    if (prefersReducedMotion() || getDevicePerformanceMode() === 'battery-saver') {
      return;
    }
    if (!this.overlay) {
      return;
    }
    const now = this.options.scene.time?.now ?? 0;
    const durationMs = Math.max(40, opts.durationMs ?? 180);
    if (this.transientFlashes.length >= MAX_TRANSIENT_LIGHT_FLASHES) {
      this.transientFlashes.shift();
    }
    this.transientFlashes.push({
      x,
      y,
      radius: Math.max(8, opts.radius),
      color: opts.color,
      alpha: Math.min(1, Math.max(0.05, opts.alpha ?? 0.55)),
      startedAt: now,
      durationMs,
    });
  }

  reset(): boolean {
    this.transientFlashes = [];
    const structureChanged = this.destroyOverlays();
    this.debugState = {
      mode: 'off',
      darkness: DEFAULT_ROOM_LIGHTING_DARKNESS,
      radius: DEFAULT_ROOM_LIGHTING_RADIUS,
      rendererPath: 'off',
      activeRoomId: null,
      emitterCount: 0,
      playerGhostEmitterCount: 0,
      staticObjectEmitterCount: 0,
      staticTileEmitterCount: 0,
      glowEmitterCount: 0,
      ambientOverlayCount: 0,
      fallbackReason: null,
    };
    return structureChanged;
  }

  destroy(): void {
    this.reset();
  }

  sync(input: RoomLightingFrameInput): boolean {
    const lighting = cloneRoomLightingSettings(input.lighting ?? null);
    const activeRoomId = input.roomId ?? null;
    const ambientBounds = input.ambientBounds ?? [];
    const emitterCount = input.emitters.length;
    const debugCounts = resolveDebugCounts(input.emitters, input.debugCounts);
    let structureChanged = false;

    if (!activeRoomId || !input.bounds) {
      this.transientFlashes = [];
      structureChanged = this.destroyOverlays();
      this.debugState = {
        mode: lighting.mode,
        darkness: lighting.darkness,
        radius: lighting.radius,
        rendererPath: 'off',
        activeRoomId,
        emitterCount: 0,
        playerGhostEmitterCount: 0,
        staticObjectEmitterCount: 0,
        staticTileEmitterCount: 0,
        glowEmitterCount: 0,
        ambientOverlayCount: 0,
        fallbackReason: null,
      };
      return structureChanged;
    }

    if (!roomLightingUsesDynamicOverlay(lighting)) {
      this.transientFlashes = [];
      structureChanged = this.destroyOverlays();
      this.debugState = {
        mode: lighting.mode,
        darkness: lighting.darkness,
        radius: lighting.radius,
        rendererPath: 'off',
        activeRoomId,
        emitterCount,
        playerGhostEmitterCount: debugCounts.playerGhostEmitterCount,
        staticObjectEmitterCount: debugCounts.staticObjectEmitterCount,
        staticTileEmitterCount: debugCounts.staticTileEmitterCount,
        glowEmitterCount: 0,
        ambientOverlayCount: 0,
        fallbackReason: null,
      };
      return structureChanged;
    }

    if (!this.supportsDynamicLighting()) {
      this.transientFlashes = [];
      structureChanged = this.destroyOverlays();
      this.debugState = {
        mode: lighting.mode,
        darkness: lighting.darkness,
        radius: lighting.radius,
        rendererPath: 'canvas-disabled',
        activeRoomId,
        emitterCount,
        playerGhostEmitterCount: debugCounts.playerGhostEmitterCount,
        staticObjectEmitterCount: debugCounts.staticObjectEmitterCount,
        staticTileEmitterCount: debugCounts.staticTileEmitterCount,
        glowEmitterCount: 0,
        ambientOverlayCount: 0,
        fallbackReason: 'Dynamic room lighting requires WebGL.',
      };
      return structureChanged;
    }

    structureChanged = this.ensureOverlays(input.bounds);
    if (!this.overlay || !this.glowOverlay) {
      this.debugState = {
        mode: lighting.mode,
        darkness: lighting.darkness,
        radius: lighting.radius,
        rendererPath: 'canvas-disabled',
        activeRoomId,
        emitterCount,
        playerGhostEmitterCount: debugCounts.playerGhostEmitterCount,
        staticObjectEmitterCount: debugCounts.staticObjectEmitterCount,
        staticTileEmitterCount: debugCounts.staticTileEmitterCount,
        glowEmitterCount: 0,
        ambientOverlayCount: 0,
        fallbackReason: 'Unable to create lighting overlay.',
      };
      return structureChanged;
    }

    const defaultRevealRadiusPx = resolvePlayerAuraDarkAuraDiameter(lighting.radius) * 0.5;
    const ambientAlpha = resolvePlayerAuraDarkAmbientAlpha(lighting.darkness);
    const darkTint = resolveBiomeDarkTint(input.backgroundId);
    const nowMs = this.options.scene.time.now;
    const beatPulse = !prefersReducedMotion() && typeof input.beatPulse === 'number' && input.beatPulse > 0
      ? Math.min(1, input.beatPulse)
      : 0;

    this.overlay.clear();
    this.overlay.fill(
      darkTint,
      ambientAlpha,
      0,
      0,
      input.bounds.width,
      input.bounds.height,
    );
    if (this.glowOverlayHasGlows) this.glowOverlay.clear();

    // Each DynamicTexture erase/drawFrame is its own render-target capture and blit, so
    // per-emitter calls cost two framebuffer switches each. Every light is drawn into one
    // capture instead: erasing their combined alpha once leaves (1-a1)(1-a2)…, the same
    // darkness as erasing them one by one.
    // Two fixed 256px radial-gradient textures are scaled per emitter via reusable stamps,
    // avoiding unbounded per-integer-diameter CanvasTexture leaks during flicker animation.
    const reveals: Array<{ diameter: number; x: number; y: number }> = [];
    const glows: Array<{ diameter: number; x: number; y: number; alpha: number; tint: number }> = [];
    let glowEmitterCount = 0;
    for (const emitter of input.emitters) {
      const resolved = resolveEmitterState(
        emitter,
        defaultRevealRadiusPx,
        nowMs * 0.001,
      );
      const revealDiameter = Math.max(2, Math.round(resolved.revealRadiusPx * 2));
      const localRevealX = emitter.x - input.bounds.x - revealDiameter * 0.5;
      const localRevealY = emitter.y - input.bounds.y - revealDiameter * 0.5;
      reveals.push({ diameter: revealDiameter, x: localRevealX, y: localRevealY });

      if (
        typeof emitter.glowColor === 'number'
        && resolved.glowRadiusPx > 0
        && resolved.glowAlpha > 0.001
      ) {
        const pulseRadiusScale = 1 + beatPulse * 0.14;
        const pulseAlphaScale = 1 + beatPulse * 0.16;
        const glowDiameter = Math.max(2, Math.round(resolved.glowRadiusPx * 2 * pulseRadiusScale));
        const localGlowX = emitter.x - input.bounds.x - glowDiameter * 0.5;
        const localGlowY = emitter.y - input.bounds.y - glowDiameter * 0.5;
        glows.push({
          diameter: glowDiameter,
          x: localGlowX,
          y: localGlowY,
          alpha: Math.min(1, resolved.glowAlpha * pulseAlphaScale),
          tint: emitter.glowColor,
        });
        glowEmitterCount += 1;
      }
    }

    if (this.transientFlashes.length > 0) {
      const remaining: ActiveTransientLightFlash[] = [];
      for (const flash of this.transientFlashes) {
        const elapsed = nowMs - flash.startedAt;
        if (elapsed >= flash.durationMs) continue;
        const progress = Math.max(0, elapsed / flash.durationMs);
        const fade = (1 - progress) * (1 - progress);
        const revealDiameter = Math.max(4, Math.round(flash.radius * 2 * (0.75 + 0.35 * progress)));
        reveals.push({
          diameter: revealDiameter,
          x: flash.x - input.bounds.x - revealDiameter * 0.5,
          y: flash.y - input.bounds.y - revealDiameter * 0.5,
        });
        const glowDiameter = Math.max(4, Math.round(flash.radius * 2.2 * (0.8 + 0.25 * progress)));
        glows.push({
          diameter: glowDiameter,
          x: flash.x - input.bounds.x - glowDiameter * 0.5,
          y: flash.y - input.bounds.y - glowDiameter * 0.5,
          alpha: Math.min(1, flash.alpha * fade),
          tint: flash.color,
        });
        remaining.push(flash);
      }
      this.transientFlashes = remaining;
    }

    if (reveals.length > 0) {
      const auraStamp = this.ensureLightStamp('aura');
      if (auraStamp) {
        this.overlay.beginDraw();
        for (const reveal of reveals) {
          auraStamp.setDisplaySize(reveal.diameter, reveal.diameter);
          this.overlay.batchDraw(auraStamp, reveal.x, reveal.y);
        }
        this.overlay.endDraw(true);
      }
    }
    // Dark rooms without glowing lights skip the full-room additive draw of an empty texture.
    this.glowOverlay.setVisible(glows.length > 0);
    if (glows.length > 0) {
      const glowStamp = this.ensureLightStamp('glow');
      if (glowStamp) {
        this.glowOverlay.beginDraw();
        for (const glow of glows) {
          glowStamp.setDisplaySize(glow.diameter, glow.diameter);
          glowStamp.setAlpha(glow.alpha);
          glowStamp.setTint(glow.tint);
          this.glowOverlay.batchDraw(glowStamp, glow.x, glow.y);
        }
        this.glowOverlay.endDraw();
      }
    }
    this.glowOverlayHasGlows = glows.length > 0;

    structureChanged = this.syncAmbientOverlays(ambientBounds, ambientAlpha, darkTint) || structureChanged;

    this.debugState = {
      mode: lighting.mode,
      darkness: lighting.darkness,
      radius: lighting.radius,
      rendererPath: 'webgl',
      activeRoomId,
      emitterCount,
      playerGhostEmitterCount: debugCounts.playerGhostEmitterCount,
      staticObjectEmitterCount: debugCounts.staticObjectEmitterCount,
      staticTileEmitterCount: debugCounts.staticTileEmitterCount,
      glowEmitterCount,
      ambientOverlayCount: ambientBounds.length,
      fallbackReason: null,
    };
    return structureChanged;
  }

  getDebugState(): RoomLightingDebugState {
    return {
      ...this.debugState,
    };
  }

  private supportsDynamicLighting(): boolean {
    return this.options.scene.game.renderer.type === Phaser.WEBGL;
  }

  private ensureLightStamp(kind: 'aura' | 'glow'): Phaser.GameObjects.Image | null {
    if (kind === 'aura') {
      ensureFixedRoomLightTexture(this.options.scene, ROOM_LIGHT_AURA_TEXTURE_KEY, [
        [0, 'rgba(255, 255, 255, 1)'],
        [0.32, 'rgba(255, 255, 255, 0.98)'],
        [0.62, 'rgba(255, 255, 255, 0.55)'],
        [1, 'rgba(255, 255, 255, 0)'],
      ]);
      if (!this.options.scene.textures.exists(ROOM_LIGHT_AURA_TEXTURE_KEY)) {
        return null;
      }
      if (!this.auraStamp) {
        this.auraStamp = this.options.scene.make.image({ key: ROOM_LIGHT_AURA_TEXTURE_KEY, add: false });
        this.auraStamp.setOrigin(0, 0);
      }
      return this.auraStamp;
    }

    ensureFixedRoomLightTexture(this.options.scene, ROOM_LIGHT_GLOW_TEXTURE_KEY, [
      [0, 'rgba(255, 255, 255, 1)'],
      [0.2, 'rgba(255, 255, 255, 0.92)'],
      [0.58, 'rgba(255, 255, 255, 0.36)'],
      [1, 'rgba(255, 255, 255, 0)'],
    ]);
    if (!this.options.scene.textures.exists(ROOM_LIGHT_GLOW_TEXTURE_KEY)) {
      return null;
    }
    if (!this.glowStamp) {
      this.glowStamp = this.options.scene.make.image({ key: ROOM_LIGHT_GLOW_TEXTURE_KEY, add: false });
      this.glowStamp.setOrigin(0, 0);
    }
    return this.glowStamp;
  }

  private ensureOverlays(bounds: RoomLightingBounds): boolean {
    let structureChanged = false;

    if (
      this.overlay
      && Math.round(this.overlay.width) === Math.round(bounds.width)
      && Math.round(this.overlay.height) === Math.round(bounds.height)
    ) {
      this.overlay.setPosition(bounds.x, bounds.y);
      this.overlay.setVisible(true);
    } else {
      this.overlay?.destroy();
      this.overlay = this.options.scene.add.renderTexture(bounds.x, bounds.y, bounds.width, bounds.height);
      this.overlay.setOrigin(0, 0);
      this.overlay.setDepth(this.options.overlayDepth + 1);
      structureChanged = true;
    }

    if (
      this.glowOverlay
      && Math.round(this.glowOverlay.width) === Math.round(bounds.width)
      && Math.round(this.glowOverlay.height) === Math.round(bounds.height)
    ) {
      this.glowOverlay.setPosition(bounds.x, bounds.y);
      this.glowOverlay.setVisible(true);
    } else {
      this.glowOverlay?.destroy();
      this.glowOverlayHasGlows = false;
      this.glowOverlay = this.options.scene.add.renderTexture(
        bounds.x,
        bounds.y,
        bounds.width,
        bounds.height,
      );
      this.glowOverlay.setOrigin(0, 0);
      this.glowOverlay.setDepth(this.options.overlayDepth + 2);
      this.glowOverlay.setBlendMode(Phaser.BlendModes.ADD);
      structureChanged = true;
    }

    return structureChanged;
  }

  private syncAmbientOverlays(
    boundsList: RoomLightingBounds[],
    ambientAlpha: number,
    darkTint: number = RETRO_COLORS.backgroundNumber,
  ): boolean {
    let structureChanged = false;

    while (this.ambientOverlays.length > boundsList.length) {
      const overlay = this.ambientOverlays.pop();
      overlay?.destroy();
      structureChanged = true;
    }

    while (this.ambientOverlays.length < boundsList.length) {
      const bounds = boundsList[this.ambientOverlays.length];
      const overlay = this.options.scene.add.rectangle(
        bounds.x,
        bounds.y,
        bounds.width,
        bounds.height,
        darkTint,
        ambientAlpha,
      );
      overlay.setOrigin(0, 0);
      overlay.setDepth(this.options.overlayDepth);
      this.ambientOverlays.push(overlay);
      structureChanged = true;
    }

    for (let index = 0; index < boundsList.length; index += 1) {
      const bounds = boundsList[index];
      const overlay = this.ambientOverlays[index];
      if (!overlay) {
        continue;
      }
      overlay.setPosition(bounds.x, bounds.y);
      if (
        Math.round(overlay.width) !== Math.round(bounds.width)
        || Math.round(overlay.height) !== Math.round(bounds.height)
      ) {
        overlay.setSize(bounds.width, bounds.height);
      }
      overlay.setFillStyle(darkTint, ambientAlpha);
      overlay.setVisible(true);
    }

    return structureChanged;
  }

  private destroyOverlays(): boolean {
    let structureChanged = false;

    if (this.overlay) {
      this.overlay.destroy();
      this.overlay = null;
      structureChanged = true;
    }

    if (this.glowOverlay) {
      this.glowOverlay.destroy();
      this.glowOverlay = null;
      structureChanged = true;
    }

    if (this.auraStamp) {
      this.auraStamp.destroy();
      this.auraStamp = null;
    }

    if (this.glowStamp) {
      this.glowStamp.destroy();
      this.glowStamp = null;
    }

    for (const overlay of this.ambientOverlays) {
      overlay.destroy();
      structureChanged = true;
    }
    this.ambientOverlays = [];

    return structureChanged;
  }
}

function resolveDebugCounts(
  emitters: RoomLightingEmitter[],
  input?: Partial<RoomLightingFrameDebugCounts>,
): RoomLightingFrameDebugCounts {
  return {
    playerGhostEmitterCount:
      input?.playerGhostEmitterCount
      ?? emitters.filter((emitter) => emitter.sourceType === 'player' || emitter.sourceType === 'ghost').length,
    staticObjectEmitterCount:
      input?.staticObjectEmitterCount
      ?? emitters.filter((emitter) => emitter.sourceType === 'object').length,
    staticTileEmitterCount:
      input?.staticTileEmitterCount
      ?? emitters.filter((emitter) => emitter.sourceType === 'tile').length,
  };
}

function resolveEmitterState(
  emitter: RoomLightingEmitter,
  defaultRevealRadiusPx: number,
  nowSeconds: number,
): ResolvedEmitterState {
  const baseRevealRadiusPx = Math.max(2, emitter.revealRadiusPx ?? defaultRevealRadiusPx);
  const baseGlowRadiusPx = Math.max(0, emitter.glowRadiusPx ?? 0);
  const baseGlowAlpha = Math.max(0, Math.min(1, emitter.glowAlpha ?? 0));
  // Flickering lights hold steady for players who ask for less motion (F173).
  if (!emitter.flicker || prefersReducedMotion()) {
    return {
      revealRadiusPx: baseRevealRadiusPx,
      glowRadiusPx: baseGlowRadiusPx,
      glowAlpha: baseGlowAlpha,
    };
  }

  const { flicker } = emitter;
  const primaryWave = Math.sin(nowSeconds * flicker.speedHz * Math.PI * 2 + flicker.phaseSeed);
  const secondaryWave = Math.sin(
    nowSeconds * flicker.speedHz * Math.PI * 2 * 1.73 + flicker.phaseSeed * 1.61,
  );
  const wave = primaryWave * 0.65 + secondaryWave * 0.35;
  const radiusScale = Math.max(0.6, 1 + wave * flicker.radiusAmplitude);
  const alphaScale = Math.max(0.45, 1 + wave * flicker.alphaAmplitude);

  return {
    revealRadiusPx: baseRevealRadiusPx * radiusScale,
    glowRadiusPx: baseGlowRadiusPx * radiusScale,
    glowAlpha: Math.max(0, Math.min(1, baseGlowAlpha * alphaScale)),
  };
}

function ensureFixedRoomLightTexture(
  scene: Phaser.Scene,
  textureKey: string,
  colorStops: Array<[number, string]>,
): string {
  if (scene.textures.exists(textureKey)) {
    return textureKey;
  }
  if (typeof document === 'undefined') {
    return textureKey;
  }

  const canvas = document.createElement('canvas');
  canvas.width = ROOM_LIGHT_TEXTURE_SIZE;
  canvas.height = ROOM_LIGHT_TEXTURE_SIZE;
  const context = canvas.getContext('2d');
  if (!context) {
    return textureKey;
  }

  const center = ROOM_LIGHT_TEXTURE_SIZE * 0.5;
  const gradient = context.createRadialGradient(center, center, center * 0.1, center, center, center);
  for (const [offset, color] of colorStops) {
    gradient.addColorStop(offset, color);
  }
  context.clearRect(0, 0, ROOM_LIGHT_TEXTURE_SIZE, ROOM_LIGHT_TEXTURE_SIZE);
  context.fillStyle = gradient;
  context.fillRect(0, 0, ROOM_LIGHT_TEXTURE_SIZE, ROOM_LIGHT_TEXTURE_SIZE);
  const texture = addStaticCanvasTexture(scene.textures, textureKey, canvas);
  texture?.setFilter?.(Phaser.Textures?.FilterMode?.LINEAR ?? 0);

  return textureKey;
}
