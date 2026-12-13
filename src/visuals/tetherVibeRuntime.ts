import Phaser from 'phaser';
import {
  BOYGAME_TILESET_KEY,
  decodeTileDataValue,
  ROOM_HEIGHT,
  ROOM_PX_HEIGHT,
  ROOM_PX_WIDTH,
  ROOM_WIDTH,
  TILESETS,
  TILE_SIZE,
} from '../config';
import { parseCustomBackground, parseSolidColorBackgroundColor } from '../backgrounds/model';
import { resolveBiomeDarkTint } from '../lighting/biomeTint';
import { getDevicePerformanceMode } from '../performance/devicePerformanceMode';
import type { RoomSnapshot, RoomSnapshotView } from '../persistence/roomModel';
import type { LoadedRoomObject } from '../scenes/overworld/liveObjects/model';
import { getRoomSpecialTileIndex } from '../scenes/overworld/specialTileRooms';
import type { LoadedFullRoom } from '../scenes/overworld/worldStreaming';
import { prefersReducedMotion } from '../ui/reducedMotion';
import { addStaticCanvasTexture } from './staticCanvasTexture';
import { getTetherVibeSettings, type TetherVibeSettings } from './tetherVibeSettings';
import type {
  TetherVibeFrameInput,
  TetherVibeSplashEvent,
} from './tetherVibeLoader';
import { TetherVibeDomShell } from './tetherVibeTunerUi';

const LIGHT_TEXTURE_SIZE = 256;
const CUTOUT_TEXTURE_KEY = '__tether_vibe_cutout_256';
const GLOW_TEXTURE_KEY = '__tether_vibe_glow_256';
const WATER_REFLECTION_TEXTURE_KEY = '__tether_vibe_water_reflections';

const WATER_REFLECTION_DEPTH = 26.35;
const FX_GRAPHICS_DEPTH = 27.6;
const MOTES_GRAPHICS_DEPTH = 34.4;
const VEIL_DEPTH = 35.1;
const GLOW_DEPTH = 36.1;

const MAX_RIPPLES = 36;
const MAX_DROPS = 72;
const MAX_MIST = 48;
const MAX_GLINTS = 48;
const MAX_FLASHES = 10;

interface RoomVibeProfile {
  signature: string;
  label: string;
  moodScale: number;
  lightSpillScale: number;
  moteScale: number;
  allowColoredPlayerGlow: boolean;
}

interface WaterSurfaceRun {
  x1: number;
  x2: number;
  surfaceY: number;
  bottomY: number;
  /** True for static water tiles; false for already-animated water sprites with built-in wave crests. */
  drawWaterline: boolean;
}

interface WaterMaskRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface RoomWaterAnalysis {
  signature: string;
  hasWater: boolean;
  rects: WaterMaskRect[];
  surfaceRuns: WaterSurfaceRun[];
  surfaceLights: Array<{ x: number; y: number; color: number }>;
}

interface RippleParticle {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  age: number;
  duration: number;
  color: number;
  underwater: boolean;
}

interface DropParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  duration: number;
  color: number;
  size: number;
}

interface MistParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  duration: number;
  color: number;
  startSize: number;
  endSize: number;
}

interface GlintParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  duration: number;
  color: number;
  phase: number;
}

interface TransientGlowFlash {
  x: number;
  y: number;
  radius: number;
  color: number;
  alpha: number;
  age: number;
  duration: number;
}

const WATER_OBJECT_IDS = new Set([
  'swimmable_water_pool',
  'swimmable_water_ripple',
  'water_surface_a',
  'water_surface_b',
]);

const WATER_RIPPLE_OBJECT_IDS = new Set([
  'swimmable_water_ripple',
  'water_surface_b',
]);

const BRIGHT_BACKGROUNDS = new Set([
  'grassland',
  'meadow',
  'mountains',
  'desert',
]);

const LUSH_BACKGROUNDS = new Set([
  'forest',
  'jungle_vines',
]);

const DARK_BACKGROUNDS = new Set([
  'cave',
  'dark_forest',
  'spooky_moon',
  'spooky_mountain',
  'aurora',
]);

const STYLIZED_PURE_TILESET_KEYS = new Set([
  BOYGAME_TILESET_KEY,
  'wampos95',
]);

const DARK_TILESET_KEYS = new Set([
  'cave',
  'gothic',
  'lava',
  'cybercity yellow',
  'cybercity pink',
  'cybercity_extras',
]);

function hashRoomSeed(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededUnit(seed: number, index: number, channel: number): number {
  let n = (seed ^ Math.imul(index + 1, 374761393) ^ Math.imul(channel + 1, 668265263)) >>> 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function findTilesetKeyForGid(gid: number): string | null {
  for (let i = TILESETS.length - 1; i >= 0; i -= 1) {
    const ts = TILESETS[i];
    if (gid >= ts.firstGid && gid < ts.firstGid + ts.tileCount) {
      return ts.key;
    }
  }
  return null;
}

function resolveRoomVibeProfile(room: RoomSnapshotView): RoomVibeProfile {
  const signature = `${room.id}:${room.version}:${room.updatedAt}:${room.background ?? ''}`;

  // Sample terrain + background layers once per room to detect pure retro themes (Game Boy / WampOS)
  // or naturally dark dungeon/cyber tilesets.
  let totalTiles = 0;
  let stylizedPureTiles = 0;
  let boygameTiles = 0;
  let wamposTiles = 0;
  let darkTiles = 0;
  const layers = [room.tileData.terrain, room.tileData.background] as const;
  for (const layer of layers) {
    for (let ty = 0; ty < ROOM_HEIGHT; ty += 1) {
      const row = layer[ty];
      if (!row) continue;
      for (let tx = 0; tx < ROOM_WIDTH; tx += 1) {
        const gid = decodeTileDataValue(row[tx]).gid;
        if (gid <= 0) continue;
        const key = findTilesetKeyForGid(gid);
        if (!key || key === 'special') continue;
        totalTiles += 1;
        if (STYLIZED_PURE_TILESET_KEYS.has(key)) {
          stylizedPureTiles += 1;
          if (key === BOYGAME_TILESET_KEY) boygameTiles += 1;
          if (key === 'wampos95') wamposTiles += 1;
        } else if (DARK_TILESET_KEYS.has(key)) {
          darkTiles += 1;
        }
      }
    }
  }

  // Keep Game Boy & WampOS 95 rooms authentic — no twilight veil, neon spill, or mismatched fireflies.
  if (totalTiles >= 6 && stylizedPureTiles / totalTiles >= 0.45) {
    return {
      signature,
      label: boygameTiles >= wamposTiles ? 'room: GAMEBOY' : 'room: WAMPOS',
      moodScale: 0,
      lightSpillScale: 0,
      moteScale: 0,
      allowColoredPlayerGlow: false,
    };
  }

  const bg = room.background ?? 'none';

  // Custom photo backgrounds stay clean and bright.
  if (parseCustomBackground(bg)) {
    return {
      signature,
      label: 'room: PHOTO',
      moodScale: 0.1,
      lightSpillScale: 0.35,
      moteScale: 0.5,
      allowColoredPlayerGlow: false,
    };
  }

  // Solid color backgrounds scale automatically by their luminance!
  const solidHex = parseSolidColorBackgroundColor(bg);
  if (solidHex) {
    const lum = hexLuminance(solidHex);
    if (lum > 0.36) {
      return {
        signature,
        label: 'room: BRIGHT',
        moodScale: 0.1,
        lightSpillScale: 0.32,
        moteScale: 0.5,
        allowColoredPlayerGlow: false,
      };
    }
    if (lum < 0.14) {
      return {
        signature,
        label: 'room: DARK',
        moodScale: 2.1,
        lightSpillScale: 1.35,
        moteScale: 1.15,
        allowColoredPlayerGlow: true,
      };
    }
    return {
      signature,
      label: 'room: MID',
      moodScale: 1.0,
      lightSpillScale: 0.85,
      moteScale: 0.9,
      allowColoredPlayerGlow: true,
    };
  }

  if (BRIGHT_BACKGROUNDS.has(bg)) {
    return {
      signature,
      label: 'room: BRIGHT',
      moodScale: 0.12,
      lightSpillScale: 0.38,
      moteScale: 0.55,
      allowColoredPlayerGlow: false,
    };
  }

  if (DARK_BACKGROUNDS.has(bg)) {
    return {
      signature,
      label: 'room: DARK',
      moodScale: 2.2,
      lightSpillScale: 1.35,
      moteScale: 1.15,
      allowColoredPlayerGlow: true,
    };
  }

  if (LUSH_BACKGROUNDS.has(bg)) {
    return {
      signature,
      label: 'room: LUSH',
      moodScale: 1.0,
      lightSpillScale: 0.85,
      moteScale: 1.0,
      allowColoredPlayerGlow: true,
    };
  }

  // Default ('none' starfield / void): dark tilesets get full Tether contrast; others get balanced mood.
  const mostlyDarkTiles = totalTiles >= 6 && darkTiles / totalTiles >= 0.4;
  return {
    signature,
    label: mostlyDarkTiles ? 'room: DARK' : 'room: VOID',
    moodScale: mostlyDarkTiles ? 2.1 : 1.35,
    lightSpillScale: mostlyDarkTiles ? 1.35 : 1.05,
    moteScale: 1.0,
    allowColoredPlayerGlow: true,
  };
}

function resolveComplementaryMoteColors(backgroundId: string | null | undefined): readonly number[] {
  if (backgroundId === 'desert') {
    return [0x8ef5ff, 0xffe599, 0x9fffe5];
  }
  if (backgroundId === 'spooky_moon' || backgroundId === 'spooky_mountain') {
    return [0xdcff7a, 0xffe48a, 0x9cf7ff];
  }
  return [0xd8ff78, 0xffe885, 0x98ffe2];
}

function resolveMoodDarkTint(backgroundId: string | null | undefined): number {
  if (!backgroundId || backgroundId === 'none') {
    return 0x050916;
  }
  return resolveBiomeDarkTint(backgroundId);
}

function ensureRadialTexture(
  scene: Phaser.Scene,
  key: string,
  stops: readonly [number, string][],
): boolean {
  if (scene.textures.exists(key)) return true;
  if (typeof document === 'undefined') return false;
  const canvas = document.createElement('canvas');
  canvas.width = LIGHT_TEXTURE_SIZE;
  canvas.height = LIGHT_TEXTURE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  const center = LIGHT_TEXTURE_SIZE * 0.5;
  const grad = ctx.createRadialGradient(center, center, center * 0.08, center, center, center);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  ctx.clearRect(0, 0, LIGHT_TEXTURE_SIZE, LIGHT_TEXTURE_SIZE);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, LIGHT_TEXTURE_SIZE, LIGHT_TEXTURE_SIZE);
  const tex = addStaticCanvasTexture(scene.textures, key, canvas);
  tex?.setFilter?.(Phaser.Textures?.FilterMode?.LINEAR ?? 0);
  return scene.textures.exists(key);
}

interface RawWaterBox {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

function analyzeRoomWater(
  room: RoomSnapshotView,
  loadedRoom: LoadedFullRoom<LoadedRoomObject, unknown> | null,
  roomOrigin: { x: number; y: number },
): RoomWaterAnalysis {
  const signature = `${room.id}:${room.version}:${room.updatedAt}:${loadedRoom?.liveObjects.length ?? 0}`;
  const rects: WaterMaskRect[] = [];
  const surfaceRuns: WaterSurfaceRun[] = [];
  let hasWater = false;

  // 1. Static special `water` tiles (16x16 grid) — draw BOTH reflections AND flush glowing waterline!
  const tileGrid = new Uint8Array(ROOM_WIDTH * ROOM_HEIGHT);
  let hasTileWater = false;
  const specialIndex = getRoomSpecialTileIndex(room.tileData as RoomSnapshot['tileData']);
  if (specialIndex.hasSpecialTiles) {
    for (let ty = 0; ty < ROOM_HEIGHT; ty += 1) {
      for (let tx = 0; tx < ROOM_WIDTH; tx += 1) {
        const matches = specialIndex.cells[ty * ROOM_WIDTH + tx];
        if (!matches) continue;
        for (const match of matches) {
          if (match.kind === 'water') {
            tileGrid[ty * ROOM_WIDTH + tx] = 1;
            hasTileWater = true;
            hasWater = true;
            break;
          }
        }
      }
    }
  }

  if (hasTileWater) {
    for (let ty = 0; ty < ROOM_HEIGHT; ty += 1) {
      let runStart = -1;
      for (let tx = 0; tx <= ROOM_WIDTH; tx += 1) {
        const filled = tx < ROOM_WIDTH && tileGrid[ty * ROOM_WIDTH + tx] > 0;
        if (filled && runStart < 0) {
          runStart = tx;
        } else if (!filled && runStart >= 0) {
          rects.push({
            x: runStart * TILE_SIZE,
            y: ty * TILE_SIZE,
            width: (tx - runStart) * TILE_SIZE,
            height: TILE_SIZE,
          });
          runStart = -1;
        }
      }
    }

    for (let ty = 0; ty < ROOM_HEIGHT; ty += 1) {
      let runStart = -1;
      let maxDepthRows = 1;
      for (let tx = 0; tx <= ROOM_WIDTH; tx += 1) {
        const isSurface =
          tx < ROOM_WIDTH &&
          tileGrid[ty * ROOM_WIDTH + tx] > 0 &&
          (ty === 0 || tileGrid[(ty - 1) * ROOM_WIDTH + tx] === 0);
        if (isSurface) {
          if (runStart < 0) {
            runStart = tx;
            maxDepthRows = 1;
          }
          let depthRows = 1;
          while (ty + depthRows < ROOM_HEIGHT && tileGrid[(ty + depthRows) * ROOM_WIDTH + tx] > 0) {
            depthRows += 1;
          }
          if (depthRows > maxDepthRows) maxDepthRows = depthRows;
        } else if (runStart >= 0) {
          surfaceRuns.push({
            x1: runStart * TILE_SIZE,
            x2: tx * TILE_SIZE,
            surfaceY: ty * TILE_SIZE + 1,
            bottomY: (ty + maxDepthRows) * TILE_SIZE,
            drawWaterline: true,
          });
          runStart = -1;
        }
      }
    }
  }

  // 2. Animated water objects (`water_surface_a/b`, `swimmable_water_pool/ripple`):
  // Use exact pixel bounds tucked cleanly beneath their built-in animated wave crest,
  // merge stacked/adjacent pools, and skip the duplicate squiggly waterline (`drawWaterline: false`)!
  if (loadedRoom) {
    const objectBoxes: RawWaterBox[] = [];
    for (const obj of loadedRoom.liveObjects) {
      if (!obj.sprite.active) continue;
      const id = obj.config.id;
      if (!WATER_OBJECT_IDS.has(id)) continue;

      const bounds = obj.sprite.getBounds();
      const topInset = WATER_RIPPLE_OBJECT_IDS.has(id) ? 4 : 6;
      const x1 = Math.max(0, Math.round(bounds.left - roomOrigin.x));
      const x2 = Math.min(ROOM_PX_WIDTH, Math.round(bounds.right - roomOrigin.x));
      const y1 = Math.max(0, Math.round(bounds.top - roomOrigin.y + topInset));
      const y2 = Math.min(ROOM_PX_HEIGHT, Math.round(bounds.bottom - roomOrigin.y));
      if (x2 <= x1 || y2 <= y1) continue;

      hasWater = true;
      objectBoxes.push({ x1, x2, y1, y2 });
      rects.push({ x: x1, y: y1, width: x2 - x1, height: y2 - y1 });
    }

    if (objectBoxes.length > 0) {
      // Keep only boxes that have no other water box directly covering their top edge.
      const topBoxes = objectBoxes.filter((box) => {
        const midX = (box.x1 + box.x2) * 0.5;
        return !objectBoxes.some(
          (other) =>
            other !== box &&
            other.x1 <= midX &&
            other.x2 >= midX &&
            other.y1 < box.y1 &&
            other.y2 >= box.y1 - 8,
        );
      });

      // Group top boxes by similar surfaceY (within 3px) and merge horizontally touching spans.
      topBoxes.sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1);
      const mergedTops: RawWaterBox[] = [];
      for (const box of topBoxes) {
        const prev = mergedTops[mergedTops.length - 1];
        if (prev && Math.abs(prev.y1 - box.y1) <= 3 && box.x1 <= prev.x2 + 2) {
          prev.x2 = Math.max(prev.x2, box.x2);
          prev.y1 = Math.min(prev.y1, box.y1);
          prev.y2 = Math.max(prev.y2, box.y2);
        } else {
          mergedTops.push({ ...box });
        }
      }

      // Compute full pool depth beneath each merged surface span (so stacked rows reflect deeply!).
      for (const span of mergedTops) {
        let bottomY = span.y2;
        for (const box of objectBoxes) {
          if (box.x2 > span.x1 + 2 && box.x1 < span.x2 - 2 && box.y1 >= span.y1 - 2) {
            if (box.y2 > bottomY) bottomY = box.y2;
          }
        }
        surfaceRuns.push({
          x1: span.x1,
          x2: span.x2,
          surfaceY: span.y1,
          bottomY,
          drawWaterline: false,
        });
      }
    }
  }

  // Sample evenly spaced subtle waterline glow emitters along merged surface runs.
  const surfaceLights: Array<{ x: number; y: number; color: number }> = [];
  for (const run of surfaceRuns) {
    const span = Math.max(16, run.x2 - run.x1);
    const steps = Math.max(1, Math.min(5, Math.round(span / 80)));
    for (let i = 0; i < steps; i += 1) {
      const t = (i + 0.5) / steps;
      surfaceLights.push({
        x: run.x1 + span * t,
        y: run.surfaceY + 4,
        color: 0x2fd6ff,
      });
    }
  }

  return {
    signature,
    hasWater,
    rects,
    surfaceRuns,
    surfaceLights,
  };
}

export class TetherVibeRuntime {
  private readonly domShell: TetherVibeDomShell;
  private veilOverlay: Phaser.GameObjects.RenderTexture | null = null;
  private glowOverlay: Phaser.GameObjects.RenderTexture | null = null;
  private cutoutStamp: Phaser.GameObjects.Image | null = null;
  private glowStamp: Phaser.GameObjects.Image | null = null;

  private waterCanvasTexture: Phaser.Textures.CanvasTexture | null = null;
  private waterCtx: CanvasRenderingContext2D | null = null;
  private waterSprite: Phaser.GameObjects.Image | null = null;
  private cachedWaterAnalysis: RoomWaterAnalysis | null = null;
  private cachedRoomProfile: RoomVibeProfile | null = null;

  private fxGraphics: Phaser.GameObjects.Graphics | null = null;
  private motesGraphics: Phaser.GameObjects.Graphics | null = null;

  private readonly ripples: RippleParticle[];
  private readonly drops: DropParticle[];
  private readonly mist: MistParticle[];
  private readonly glints: GlintParticle[];
  private readonly flashes: TransientGlowFlash[];

  private lastNowMs = 0;
  private elapsedSec = 0;
  private wasInWater = false;
  private prevPlayerVy = 0;
  private lastSwimRippleSec = 0;
  private lastRoomId: string | null = null;
  private glowOverlayDirty = false;

  constructor(private readonly scene: Phaser.Scene) {
    this.domShell = new TetherVibeDomShell();
    this.ripples = Array.from({ length: MAX_RIPPLES }, () => ({
      active: false,
      x: 0,
      y: 0,
      radius: 0,
      maxRadius: 24,
      age: 0,
      duration: 0.68,
      color: 0x5ef2ff,
      underwater: false,
    }));
    this.drops = Array.from({ length: MAX_DROPS }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      age: 0,
      duration: 0.45,
      color: 0x8ef7ff,
      size: 2,
    }));
    this.mist = Array.from({ length: MAX_MIST }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      age: 0,
      duration: 0.55,
      color: 0x9ef5ff,
      startSize: 2,
      endSize: 6,
    }));
    this.glints = Array.from({ length: MAX_GLINTS }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      age: 0,
      duration: 0.3,
      color: 0xffffff,
      phase: 0,
    }));
    this.flashes = [];
  }

  syncFrame(input: TetherVibeFrameInput<LoadedRoomObject, unknown>): void {
    const settings = getTetherVibeSettings();
    const inPlay = input.inPlayMode && Boolean(input.room) && Boolean(input.roomOrigin);
    this.domShell.setPlayVisible(inPlay);

    if (!inPlay || !settings.enabled || !input.room || !input.roomOrigin) {
      this.hideAllVisuals();
      this.wasInWater = false;
      this.prevPlayerVy = 0;
      this.lastNowMs = 0;
      return;
    }

    const nowMs = input.nowMs > 0 ? input.nowMs : this.scene.time.now;
    const dtSec =
      this.lastNowMs > 0 && nowMs >= this.lastNowMs
        ? Math.min(0.05, Math.max(0.001, (nowMs - this.lastNowMs) / 1000))
        : 1 / 60;
    this.lastNowMs = nowMs;
    this.elapsedSec += dtSec;

    if (this.lastRoomId !== input.room.id) {
      this.lastRoomId = input.room.id;
      this.clearParticles();
      this.wasInWater = input.inWater;
      this.prevPlayerVy = input.playerBody?.velocity.y ?? 0;
    }

    const reducedMotion = prefersReducedMotion();
    const batterySaver = getDevicePerformanceMode() === 'battery-saver';
    const roomProfile = this.getOrResolveRoomProfile(input.room);
    this.domShell.setRoomProfileLabel(roomProfile.label);

    const waterAnalysis = this.getOrAnalyzeRoomWater(input.room, input.loadedRoom, input.roomOrigin);

    // 1. Trigger splashes & chromatic ripples from player water interaction + spatial fluid events.
    if (settings.ripplesAndSplashes > 0.01 && !reducedMotion) {
      this.processPlayerWaterRipples(input, settings);
      if (input.spatialSnapshot?.splashes.length) {
        for (const splash of input.spatialSnapshot.splashes) {
          this.spawnSplashCluster(splash, settings.ripplesAndSplashes);
        }
      }
      this.stepAndRenderParticles(dtSec, settings.ripplesAndSplashes);
    } else if (this.fxGraphics) {
      this.fxGraphics.clear();
    }

    // 2. Render real-time inverted rippled reflections & electric waterline on standard WAMP water.
    if (
      waterAnalysis.hasWater &&
      !batterySaver &&
      (settings.waterReflections > 0.01 || settings.waterlineGlow > 0.01)
    ) {
      this.renderStaticWaterReflections(
        input,
        waterAnalysis,
        settings.waterReflections,
        settings.waterlineGlow,
        reducedMotion,
      );
    } else if (this.waterSprite) {
      this.waterSprite.setVisible(false);
    }

    // 3. Render warm complementary firefly / bioluminescent spore motes (auto-scaled by room type).
    const effectiveMotes = Math.min(1, settings.ambientMotes * roomProfile.moteScale);
    if (effectiveMotes > 0.01 && !reducedMotion && !batterySaver) {
      this.renderAmbientMotes(input, effectiveMotes);
    } else if (this.motesGraphics) {
      this.motesGraphics.clear();
    }

    // 4. Render room-aware atmosphere mood veil & additive light spill (WebGL).
    this.stepFlashes(dtSec);
    const effectiveMood = Math.min(1, settings.atmosphereDepth * roomProfile.moodScale);
    const effectiveLightSpill = Math.min(1, settings.lightSpill * roomProfile.lightSpillScale);
    if (
      this.supportsWebGl() &&
      (effectiveMood > 0.01 || effectiveLightSpill > 0.01)
    ) {
      this.renderAtmosphereAndGlow(
        input,
        waterAnalysis,
        settings,
        roomProfile,
        effectiveMood,
        effectiveLightSpill,
      );
    } else {
      this.veilOverlay?.setVisible(false);
      this.glowOverlay?.setVisible(false);
    }
  }

  reset(): void {
    this.hideAllVisuals();
    this.clearParticles();
    this.cachedWaterAnalysis = null;
    this.cachedRoomProfile = null;
    this.lastRoomId = null;
    this.lastNowMs = 0;
    this.wasInWater = false;
    this.prevPlayerVy = 0;
  }

  destroy(): void {
    this.domShell.destroy();
    this.veilOverlay?.destroy();
    this.glowOverlay?.destroy();
    this.cutoutStamp?.destroy();
    this.glowStamp?.destroy();
    this.waterSprite?.destroy();
    if (this.scene.textures.exists(WATER_REFLECTION_TEXTURE_KEY)) {
      this.scene.textures.remove(WATER_REFLECTION_TEXTURE_KEY);
    }
    this.fxGraphics?.destroy();
    this.motesGraphics?.destroy();
    this.veilOverlay = null;
    this.glowOverlay = null;
    this.cutoutStamp = null;
    this.glowStamp = null;
    this.waterCanvasTexture = null;
    this.waterCtx = null;
    this.waterSprite = null;
    this.fxGraphics = null;
    this.motesGraphics = null;
  }

  private supportsWebGl(): boolean {
    return this.scene.game.renderer.type === Phaser.WEBGL;
  }

  private hideAllVisuals(): void {
    this.veilOverlay?.setVisible(false);
    this.glowOverlay?.setVisible(false);
    this.waterSprite?.setVisible(false);
    this.fxGraphics?.clear();
    this.motesGraphics?.clear();
  }

  private clearParticles(): void {
    for (const r of this.ripples) r.active = false;
    for (const d of this.drops) d.active = false;
    for (const m of this.mist) m.active = false;
    for (const g of this.glints) g.active = false;
    this.flashes.length = 0;
  }

  private getOrResolveRoomProfile(room: RoomSnapshotView): RoomVibeProfile {
    const signature = `${room.id}:${room.version}:${room.updatedAt}:${room.background ?? ''}`;
    if (this.cachedRoomProfile && this.cachedRoomProfile.signature === signature) {
      return this.cachedRoomProfile;
    }
    this.cachedRoomProfile = resolveRoomVibeProfile(room);
    return this.cachedRoomProfile;
  }

  private getOrAnalyzeRoomWater(
    room: RoomSnapshotView,
    loadedRoom: LoadedFullRoom<LoadedRoomObject, unknown> | null,
    roomOrigin: { x: number; y: number },
  ): RoomWaterAnalysis {
    const signature = `${room.id}:${room.version}:${room.updatedAt}:${loadedRoom?.liveObjects.length ?? 0}`;
    if (this.cachedWaterAnalysis && this.cachedWaterAnalysis.signature === signature) {
      return this.cachedWaterAnalysis;
    }
    this.cachedWaterAnalysis = analyzeRoomWater(room, loadedRoom, roomOrigin);
    return this.cachedWaterAnalysis;
  }

  private processPlayerWaterRipples(
    input: TetherVibeFrameInput<LoadedRoomObject, unknown>,
    settings: TetherVibeSettings,
  ): void {
    const body = input.playerBody;
    if (!body) {
      this.wasInWater = false;
      this.prevPlayerVy = 0;
      return;
    }
    const inWater = input.inWater;
    const speed = Math.hypot(body.velocity.x, body.velocity.y);
    const swimStrokeTriggered = inWater && body.velocity.y < -55 && this.prevPlayerVy > -25;

    if (inWater !== this.wasInWater) {
      // Unmistakable entry/exit 3-layer splash + chromatic surface ring!
      this.spawnSplashCluster(
        {
          x: body.center.x,
          y: inWater ? body.top + 4 : body.bottom - 2,
          vx: body.velocity.x,
          vy: body.velocity.y,
          kind: 'water',
          intensity: Math.min(1.45, 0.9 + speed / 220),
        },
        settings.ripplesAndSplashes,
      );
      this.lastSwimRippleSec = this.elapsedSec;
    } else if (
      inWater &&
      (swimStrokeTriggered || (speed > 22 && this.elapsedSec - this.lastSwimRippleSec > 0.16))
    ) {
      // Tether-style underwater chromatic aberration ripple ring!
      this.spawnRipple(
        body.center.x,
        body.center.y,
        swimStrokeTriggered ? 28 : 20 + Math.min(14, speed * 0.08),
        swimStrokeTriggered ? 0.72 : 0.62,
        0x72f7ff,
        true,
      );
      // Rising underwater micro-bubbles / glints.
      const bubbleCount = swimStrokeTriggered ? 3 : 1;
      for (let i = 0; i < bubbleCount; i += 1) {
        this.spawnGlint(
          body.center.x + (Math.random() - 0.5) * 12,
          body.center.y + (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 22,
          -28 - Math.random() * 28,
          0xd2fcff,
        );
      }
      this.lastSwimRippleSec = this.elapsedSec;
    }
    this.wasInWater = inWater;
    this.prevPlayerVy = body.velocity.y;
  }

  private spawnSplashCluster(event: TetherVibeSplashEvent, strength: number): void {
    const scale = Math.max(0.35, Math.min(1.5, (event.intensity ?? 1.0) * strength));
    const colors =
      event.kind === 'acid'
        ? { drop: 0x8cff70, mist: 0xc2ff9c, glint: 0xf4ffcf, ripple: 0x6dff62, glow: 0x5ce858 }
        : event.kind === 'lava'
          ? { drop: 0xff8a30, mist: 0xffc668, glint: 0xfff5ba, ripple: 0xff7b28, glow: 0xff6a26 }
          : event.kind === 'portal'
            ? {
                drop: event.color ?? 0x68dcff,
                mist: event.color ?? 0x9deaff,
                glint: 0xffffff,
                ripple: event.color ?? 0x68dcff,
                glow: event.color ?? 0x48c9ff,
              }
            : { drop: 0x74e8ff, mist: 0xc0f8ff, glint: 0xffffff, ripple: 0x76f6ff, glow: 0x38d4ff };

    // 1. Chromatic aberration ripple ring!
    this.spawnRipple(
      event.x,
      event.y,
      (event.kind === 'portal' ? 28 : 26) * scale,
      event.kind === 'portal' ? 0.44 : 0.68,
      colors.ripple,
      event.kind === 'portal',
    );

    // 2. Drops (ballistic burst with gravity)
    const dropCount = Math.max(4, Math.round(10 * scale));
    for (let i = 0; i < dropCount; i += 1) {
      const angle =
        event.kind === 'portal'
          ? (i / dropCount) * Math.PI * 2 + Math.random() * 0.4
          : -Math.PI * (0.12 + Math.random() * 0.76);
      const speed = (58 + Math.random() * 125) * scale;
      const vx = Math.cos(angle) * speed + (event.vx ?? 0) * 0.24;
      const vy = Math.sin(angle) * speed - (event.kind === 'portal' ? 0 : 30);
      this.spawnDrop(event.x + (Math.random() - 0.5) * 8, event.y, vx, vy, colors.drop, scale);
    }

    // 3. Mist (soft rising vapor puffs)
    const mistCount = Math.max(3, Math.round(6 * scale));
    for (let i = 0; i < mistCount; i += 1) {
      this.spawnMist(
        event.x + (Math.random() - 0.5) * 14,
        event.y - Math.random() * 5,
        (Math.random() - 0.5) * 32,
        -22 - Math.random() * 32,
        colors.mist,
      );
    }

    // 4. Glint (crisp 1-2px twinkling specular sparks)
    const glintCount = Math.max(3, Math.round(6 * scale));
    for (let i = 0; i < glintCount; i += 1) {
      this.spawnGlint(
        event.x + (Math.random() - 0.5) * 18,
        event.y - Math.random() * 10,
        (Math.random() - 0.5) * 48,
        -32 - Math.random() * 48,
        colors.glint,
      );
    }

    // 5. Transient light spill flash
    if (this.flashes.length >= MAX_FLASHES) {
      this.flashes.shift();
    }
    this.flashes.push({
      x: event.x,
      y: event.y,
      radius: (event.kind === 'portal' ? 70 : 48) * scale,
      color: colors.glow,
      alpha: Math.min(0.62, 0.36 * scale),
      age: 0,
      duration: event.kind === 'portal' ? 0.28 : 0.26,
    });
  }

  private spawnRipple(
    x: number,
    y: number,
    maxRadius: number,
    duration: number,
    color: number,
    underwater: boolean,
  ): void {
    for (const r of this.ripples) {
      if (!r.active) {
        r.active = true;
        r.x = x;
        r.y = y;
        r.radius = 3;
        r.maxRadius = maxRadius;
        r.age = 0;
        r.duration = duration;
        r.color = color;
        r.underwater = underwater;
        return;
      }
    }
  }

  private spawnDrop(
    x: number,
    y: number,
    vx: number,
    vy: number,
    color: number,
    scale: number,
  ): void {
    for (const d of this.drops) {
      if (!d.active) {
        d.active = true;
        d.x = x;
        d.y = y;
        d.vx = vx;
        d.vy = vy;
        d.age = 0;
        d.duration = 0.32 + Math.random() * 0.28;
        d.color = color;
        d.size = scale > 0.55 ? 2 : 1;
        return;
      }
    }
  }

  private spawnMist(x: number, y: number, vx: number, vy: number, color: number): void {
    for (const m of this.mist) {
      if (!m.active) {
        m.active = true;
        m.x = x;
        m.y = y;
        m.vx = vx;
        m.vy = vy;
        m.age = 0;
        m.duration = 0.4 + Math.random() * 0.34;
        m.color = color;
        m.startSize = 2.5;
        m.endSize = 6 + Math.random() * 3.5;
        return;
      }
    }
  }

  private spawnGlint(x: number, y: number, vx: number, vy: number, color: number): void {
    for (const g of this.glints) {
      if (!g.active) {
        g.active = true;
        g.x = x;
        g.y = y;
        g.vx = vx;
        g.vy = vy;
        g.age = 0;
        g.duration = 0.22 + Math.random() * 0.24;
        g.color = color;
        g.phase = Math.random() * Math.PI * 2;
        return;
      }
    }
  }

  private stepAndRenderParticles(dtSec: number, strength: number): void {
    if (!this.fxGraphics) {
      this.fxGraphics = this.scene.add.graphics().setDepth(FX_GRAPHICS_DEPTH);
    }
    const g = this.fxGraphics;
    g.clear();

    // 1. Expanding RGB chromatic aberration ripple arcs.
    for (const r of this.ripples) {
      if (!r.active) continue;
      r.age += dtSec;
      if (r.age >= r.duration) {
        r.active = false;
        continue;
      }
      const t = r.age / r.duration;
      const easeOut = 1 - (1 - t) * (1 - t);
      const rx = 3 + (r.maxRadius - 3) * easeOut;
      const ry = rx * (r.underwater ? 0.86 : 0.44);
      const alpha = Math.min(1, (1 - t) * (1 - t * 0.65) * 0.94 * Math.max(0.5, strength));
      const split = 1.8 * (1 - t * 0.35);

      // Magenta/red chromatic fringe left
      g.lineStyle(1.25, 0xff44c2, alpha * 0.72);
      g.strokeEllipse(r.x - split, r.y, rx * 2, ry * 2);
      // Electric cyan chromatic fringe right
      g.lineStyle(1.25, 0x38f6ff, alpha * 0.82);
      g.strokeEllipse(r.x + split, r.y, rx * 2, ry * 2);
      // Crisp bright core ring
      g.lineStyle(1.5, r.color, alpha);
      g.strokeEllipse(r.x, r.y, rx * 2, ry * 2);
    }

    // 2. Soft mist puffs (expanding translucent vapor)
    for (const m of this.mist) {
      if (!m.active) continue;
      m.age += dtSec;
      if (m.age >= m.duration) {
        m.active = false;
        continue;
      }
      m.x += m.vx * dtSec;
      m.y += m.vy * dtSec;
      m.vx *= Math.pow(0.18, dtSec);
      const t = m.age / m.duration;
      const size = m.startSize + (m.endSize - m.startSize) * t;
      const alpha = (1 - t) * 0.36 * strength;
      g.fillStyle(m.color, alpha);
      g.fillRect(Math.round(m.x - size * 0.5), Math.round(m.y - size * 0.5), Math.round(size), Math.round(size));
    }

    // 3. Ballistic splash drops
    for (const d of this.drops) {
      if (!d.active) continue;
      d.age += dtSec;
      if (d.age >= d.duration) {
        d.active = false;
        continue;
      }
      d.vy += 320 * dtSec;
      d.x += d.vx * dtSec;
      d.y += d.vy * dtSec;
      const t = d.age / d.duration;
      const alpha = Math.min(1, (1 - t * 0.85) * 0.96 * Math.max(0.55, strength));
      const sz = t > 0.7 ? 1 : d.size;
      g.fillStyle(d.color, alpha);
      g.fillRect(Math.round(d.x), Math.round(d.y), sz, sz);
    }

    // 4. Twinkling specular glints
    for (const gl of this.glints) {
      if (!gl.active) continue;
      gl.age += dtSec;
      if (gl.age >= gl.duration) {
        gl.active = false;
        continue;
      }
      gl.x += gl.vx * dtSec;
      gl.y += gl.vy * dtSec;
      gl.vy += 45 * dtSec;
      const t = gl.age / gl.duration;
      const twinkle = 0.6 + 0.4 * Math.sin(this.elapsedSec * 28 + gl.phase);
      const alpha = (1 - t) * twinkle * 0.98 * Math.max(0.55, strength);
      const px = Math.round(gl.x);
      const py = Math.round(gl.y);
      g.fillStyle(gl.color, alpha);
      g.fillRect(px, py, 2, 2);
      if (t < 0.55) {
        g.fillStyle(gl.color, alpha * 0.55);
        g.fillRect(px - 1, py, 4, 1);
        g.fillRect(px, py - 1, 1, 4);
      }
    }
  }

  private renderStaticWaterReflections(
    input: TetherVibeFrameInput<LoadedRoomObject, unknown>,
    water: RoomWaterAnalysis,
    reflectionStrength: number,
    waterlineStrength: number,
    reducedMotion: boolean,
  ): void {
    const origin = input.roomOrigin;
    const loadedRoom = input.loadedRoom;
    if (!origin || !loadedRoom) return;

    if (!this.waterCanvasTexture || !this.waterCtx || !this.waterSprite) {
      if (this.scene.textures.exists(WATER_REFLECTION_TEXTURE_KEY)) {
        this.scene.textures.remove(WATER_REFLECTION_TEXTURE_KEY);
      }
      const tex = this.scene.textures.createCanvas(
        WATER_REFLECTION_TEXTURE_KEY,
        ROOM_PX_WIDTH,
        ROOM_PX_HEIGHT,
      );
      if (!tex) return;
      this.waterCanvasTexture = tex;
      this.waterCtx = tex.getContext();
      this.waterSprite = this.scene.add
        .image(origin.x, origin.y, WATER_REFLECTION_TEXTURE_KEY)
        .setOrigin(0, 0)
        .setDepth(WATER_REFLECTION_DEPTH);
    }

    this.waterSprite.setPosition(origin.x, origin.y).setVisible(true);
    const ctx = this.waterCtx;
    ctx.clearRect(0, 0, ROOM_PX_WIDTH, ROOM_PX_HEIGHT);

    const sourceImage = loadedRoom.image?.texture?.getSourceImage?.() as CanvasImageSource | undefined;
    const timeSec = reducedMotion ? 0 : this.elapsedSec;

    // 1. Clipped inverted rippled reflections + deep water tint inside all standard water regions.
    ctx.save();
    ctx.beginPath();
    for (const rect of water.rects) {
      ctx.rect(rect.x, rect.y, rect.width, rect.height);
    }
    ctx.clip();

    if (reflectionStrength > 0.01) {
      for (const run of water.surfaceRuns) {
        const spanW = Math.max(1, run.x2 - run.x1);
        const depthH = Math.max(8, run.bottomY - run.surfaceY);
        const grad = ctx.createLinearGradient(0, run.surfaceY, 0, run.bottomY);
        grad.addColorStop(0, `rgba(5, 18, 38, ${(0.2 * reflectionStrength).toFixed(3)})`);
        grad.addColorStop(1, `rgba(3, 9, 24, ${(0.54 * reflectionStrength).toFixed(3)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(run.x1, run.surfaceY, spanW, depthH);

        // Inverted horizontal scanline-rippled room reflection!
        if (sourceImage) {
          const maxReflectH = Math.min(depthH, 76, run.surfaceY);
          const stripH = 2;
          for (let dy = 0; dy < maxReflectH; dy += stripH) {
            const srcY = run.surfaceY - dy - stripH;
            if (srcY < 0) break;
            const falloff = 1 - dy / maxReflectH;
            const waveX = reducedMotion
              ? 0
              : Math.sin(dy * 0.32 - timeSec * 4.2 + run.x1 * 0.04) * (1.1 + dy * 0.032);
            const alpha = (0.1 + 0.38 * falloff * falloff) * reflectionStrength;
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.translate(0, run.surfaceY + dy + stripH);
            ctx.scale(1, -1);
            ctx.drawImage(
              sourceImage,
              run.x1,
              srcY,
              spanW,
              stripH,
              run.x1 + waveX,
              0,
              spanW,
              stripH,
            );
            ctx.restore();
          }
        }

        // Mirror the player sprite upside-down when standing/jumping near this water surface!
        const playerSprite = input.playerSprite;
        if (playerSprite && playerSprite.active && playerSprite.visible) {
          const plx = playerSprite.x - origin.x;
          const ply = playerSprite.y - origin.y;
          const distAbove = run.surfaceY - ply;
          if (plx >= run.x1 - 16 && plx <= run.x2 + 16 && distAbove > -10 && distAbove < 72) {
            const frame = playerSprite.frame;
            const pSrc = frame?.source?.image as CanvasImageSource | undefined;
            if (frame && pSrc) {
              const drawW = frame.cutWidth * Math.abs(playerSprite.scaleX);
              const drawH = frame.cutHeight * Math.abs(playerSprite.scaleY);
              const reflectY = run.surfaceY + distAbove;
              const waveX = reducedMotion ? 0 : Math.sin(timeSec * 5.4 + distAbove * 0.2) * 1.4;
              ctx.save();
              ctx.globalAlpha = Math.max(0.08, (1 - Math.max(0, distAbove) / 72) * 0.46 * reflectionStrength);
              ctx.translate(plx + waveX, reflectY);
              ctx.scale(playerSprite.flipX ? -1 : 1, -1);
              ctx.drawImage(
                pSrc,
                frame.cutX,
                frame.cutY,
                frame.cutWidth,
                frame.cutHeight,
                -drawW * playerSprite.originX,
                -drawH * playerSprite.originY,
                drawW,
                drawH,
              );
              ctx.restore();
            }
          }
        }

        // Subtle horizontal caustic scanline dashes inside deep water.
        ctx.fillStyle = '#7aefff';
        for (let dy = 6; dy < depthH - 2; dy += 8) {
          const phase = timeSec * 1.9 + dy * 0.41;
          for (let sx = run.x1 + 4; sx < run.x2 - 6; sx += 18) {
            const wave = Math.sin(sx * 0.13 + phase);
            if (wave > 0.52) {
              const dashW = 4 + Math.round((wave - 0.52) * 12);
              ctx.globalAlpha = (wave - 0.52) * 0.32 * reflectionStrength;
              ctx.fillRect(Math.round(sx + wave * 2), Math.round(run.surfaceY + dy), dashW, 1);
            }
          }
        }
      }
    }
    ctx.restore();

    // 2. Razor-thin animated electric waterline ONLY on static special water tiles
    // (already-animated water_surface_* / swimmable_water_* sprites keep their built-in waves!).
    if (waterlineStrength > 0.01) {
      for (const run of water.surfaceRuns) {
        if (!run.drawWaterline) continue;

        ctx.strokeStyle = `rgba(42, 198, 255, ${(0.34 * waterlineStrength).toFixed(3)})`;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        for (let x = run.x1; x <= run.x2; x += 4) {
          const wy = run.surfaceY + Math.sin(x * 0.18 + timeSec * 4.8) * 0.9;
          if (x === run.x1) ctx.moveTo(x, wy);
          else ctx.lineTo(x, wy);
        }
        ctx.stroke();

        ctx.strokeStyle = '#a6f8ff';
        ctx.globalAlpha = Math.min(1, 0.94 * waterlineStrength);
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        for (let x = run.x1; x <= run.x2; x += 2) {
          const wy =
            run.surfaceY +
            Math.sin(x * 0.22 + timeSec * 5.2) * 0.85 +
            Math.cos(x * 0.47 - timeSec * 3.1) * 0.35;
          if (x === run.x1) ctx.moveTo(x, wy);
          else ctx.lineTo(x, wy);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }

    this.waterCanvasTexture.refresh();
  }

  private renderAmbientMotes(
    input: TetherVibeFrameInput<LoadedRoomObject, unknown>,
    moteStrength: number,
  ): void {
    const room = input.room;
    const origin = input.roomOrigin;
    if (!room || !origin) return;

    if (!this.motesGraphics) {
      this.motesGraphics = this.scene.add.graphics().setDepth(MOTES_GRAPHICS_DEPTH);
    }
    const g = this.motesGraphics;
    g.clear();

    const seed = hashRoomSeed(`${room.id}:tether-motes`);
    const colors = resolveComplementaryMoteColors(room.background);
    const count = Math.max(4, Math.round(22 * moteStrength));
    const t = this.elapsedSec;
    const playerX = input.playerBody?.center.x ?? -9999;
    const playerY = input.playerBody?.center.y ?? -9999;
    const beatBoost = Math.min(0.35, input.beatPulse * 0.35);

    for (let i = 0; i < count; i += 1) {
      const baseX = seededUnit(seed, i, 1) * ROOM_PX_WIDTH;
      const baseY = seededUnit(seed, i, 2) * ROOM_PX_HEIGHT;
      const phase = seededUnit(seed, i, 3) * Math.PI * 2;
      const driftAmp = 8 + seededUnit(seed, i, 4) * 18;
      const driftFreq = 0.32 + seededUnit(seed, i, 5) * 0.45;
      const riseSpeed = -3.5 - seededUnit(seed, i, 6) * 5.5;

      const lx =
        ((baseX + Math.sin(t * driftFreq + phase) * driftAmp) % ROOM_PX_WIDTH + ROOM_PX_WIDTH) %
        ROOM_PX_WIDTH;
      const ly =
        ((baseY + t * riseSpeed + Math.cos(t * driftFreq * 0.7 + phase) * 5) % ROOM_PX_HEIGHT +
          ROOM_PX_HEIGHT) %
        ROOM_PX_HEIGHT;
      const wx = origin.x + lx;
      const wy = origin.y + ly;

      const twinkle = 0.28 + 0.62 * (0.5 + 0.5 * Math.sin(t * 2.1 + phase * 1.9));
      const distPlayer = Math.hypot(wx - playerX, wy - playerY);
      const nearPlayerBoost = distPlayer < 88 ? (1 - distPlayer / 88) * 0.4 : 0;
      const alpha = Math.min(0.96, (twinkle + beatBoost + nearPlayerBoost) * moteStrength);
      const color = colors[i % colors.length] ?? 0xdcff78;

      const rx = Math.round(wx);
      const ry = Math.round(wy);
      g.fillStyle(color, alpha * 0.28);
      g.fillCircle(rx, ry, 4.5);
      g.fillStyle(color, alpha * 0.96);
      g.fillRect(rx - 1, ry - 1, 2, 2);
      if (i % 3 === 0) {
        g.fillStyle(0xffffff, alpha * 0.88);
        g.fillRect(rx, ry, 1, 1);
      }
    }
  }

  private stepFlashes(dtSec: number): void {
    for (let i = this.flashes.length - 1; i >= 0; i -= 1) {
      this.flashes[i].age += dtSec;
      if (this.flashes[i].age >= this.flashes[i].duration) {
        this.flashes.splice(i, 1);
      }
    }
  }

  private ensureLightingTexturesAndLayers(originX: number, originY: number): boolean {
    if (!this.veilOverlay) {
      this.veilOverlay = this.scene.add
        .renderTexture(originX, originY, ROOM_PX_WIDTH, ROOM_PX_HEIGHT)
        .setOrigin(0, 0)
        .setDepth(VEIL_DEPTH);
    } else {
      this.veilOverlay.setPosition(originX, originY);
    }

    if (!this.glowOverlay) {
      this.glowOverlay = this.scene.add
        .renderTexture(originX, originY, ROOM_PX_WIDTH, ROOM_PX_HEIGHT)
        .setOrigin(0, 0)
        .setDepth(GLOW_DEPTH)
        .setBlendMode(Phaser.BlendModes.ADD);
    } else {
      this.glowOverlay.setPosition(originX, originY);
    }

    const cutoutOk = ensureRadialTexture(this.scene, CUTOUT_TEXTURE_KEY, [
      [0, 'rgba(255, 255, 255, 1)'],
      [0.34, 'rgba(255, 255, 255, 0.92)'],
      [0.66, 'rgba(255, 255, 255, 0.42)'],
      [1, 'rgba(255, 255, 255, 0)'],
    ]);
    const glowOk = ensureRadialTexture(this.scene, GLOW_TEXTURE_KEY, [
      [0, 'rgba(255, 255, 255, 0.95)'],
      [0.24, 'rgba(255, 255, 255, 0.56)'],
      [0.58, 'rgba(255, 255, 255, 0.18)'],
      [1, 'rgba(255, 255, 255, 0)'],
    ]);

    if (cutoutOk && !this.cutoutStamp) {
      this.cutoutStamp = this.scene.make.image({ key: CUTOUT_TEXTURE_KEY, add: false }).setOrigin(0, 0);
    }
    if (glowOk && !this.glowStamp) {
      this.glowStamp = this.scene.make.image({ key: GLOW_TEXTURE_KEY, add: false }).setOrigin(0, 0);
    }

    return Boolean(this.veilOverlay && this.glowOverlay && this.cutoutStamp && this.glowStamp);
  }

  private renderAtmosphereAndGlow(
    input: TetherVibeFrameInput<LoadedRoomObject, unknown>,
    water: RoomWaterAnalysis,
    settings: TetherVibeSettings,
    roomProfile: RoomVibeProfile,
    effectiveMood: number,
    effectiveLightSpill: number,
  ): void {
    const origin = input.roomOrigin;
    const room = input.room;
    if (!origin || !room) return;
    if (!this.ensureLightingTexturesAndLayers(origin.x, origin.y)) return;

    const veil = this.veilOverlay!;
    const glow = this.glowOverlay!;
    const cutoutStamp = this.cutoutStamp!;
    const glowStamp = this.glowStamp!;

    const cutouts: Array<{ x: number; y: number; diameter: number }> = [];
    const glows: Array<{ x: number; y: number; diameter: number; tint: number; alpha: number }> = [];

    const lightScale = effectiveLightSpill;
    const beatScale = 1 + Math.min(0.18, input.beatPulse * 0.18);

    // 1. Player illumination cutout + subtle hero readability aura
    if (input.playerBody) {
      const px = input.playerBody.center.x - origin.x;
      const py = input.playerBody.center.y - origin.y - 2;
      const breathe = 1 + Math.sin(this.elapsedSec * 2.4) * 0.04;
      cutouts.push({ x: px, y: py, diameter: Math.round(215 * breathe) });
      if (lightScale > 0.01 && roomProfile.allowColoredPlayerGlow) {
        glows.push({
          x: px,
          y: py,
          diameter: Math.round(118 * breathe * beatScale),
          tint: input.inWater ? 0x5aeaff : 0xffeec2,
          alpha: (input.inWater ? 0.22 : 0.14) * lightScale,
        });
      }
    }

    // 2. Open Spatial Portals (vivid Blue & Orange neon light spill!)
    if (input.spatialSnapshot) {
      for (const portal of input.spatialSnapshot.portals) {
        const tint = portal.color === 'blue' ? 0x3cc8ff : 0xff8a24;
        const revealD = Math.round((150 + portal.bloom * 95) * beatScale);
        cutouts.push({ x: portal.x, y: portal.y, diameter: revealD });
        if (lightScale > 0.01) {
          glows.push({
            x: portal.x,
            y: portal.y,
            diameter: Math.round((135 + portal.bloom * 85) * beatScale),
            tint,
            alpha: Math.min(0.62, (0.34 + portal.bloom * 0.2) * lightScale),
          });
        }
      }

      // 3. Dynamic SPH fluid clusters & waterfalls (bioluminescent water / acid / lava glow!)
      for (const fl of input.spatialSnapshot.fluidLights) {
        cutouts.push({ x: fl.x, y: fl.y, diameter: Math.round(fl.radius * 2.2) });
        if (lightScale > 0.01) {
          glows.push({
            x: fl.x,
            y: fl.y,
            diameter: Math.round(fl.radius * 2.1 * beatScale),
            tint: fl.color,
            alpha: (fl.kind === 'lava' ? 0.34 : 0.24) * lightScale,
          });
        }
      }
    }

    // 4. Static room water surfaces (gentle bioluminescent cyan waterline spill!)
    for (const wl of water.surfaceLights) {
      cutouts.push({ x: wl.x, y: wl.y, diameter: 112 });
      if (lightScale > 0.01) {
        glows.push({
          x: wl.x,
          y: wl.y,
          diameter: Math.round(104 * beatScale),
          tint: wl.color,
          alpha: 0.16 * lightScale * Math.max(0.4, settings.waterlineGlow),
        });
      }
    }

    // 5. Existing room static light emitters (torches, lava tiles, crystals, portals, goals)
    for (const emitter of input.staticLightingEmitters) {
      const ex = emitter.x - origin.x;
      const ey = emitter.y - origin.y;
      const revealR = emitter.revealRadiusPx ?? 72;
      cutouts.push({ x: ex, y: ey, diameter: Math.round(revealR * 2) });
      if (lightScale > 0.01 && typeof emitter.glowColor === 'number') {
        const glowR = emitter.glowRadiusPx ?? revealR * 0.9;
        glows.push({
          x: ex,
          y: ey,
          diameter: Math.round(glowR * 2 * beatScale),
          tint: emitter.glowColor,
          alpha: Math.min(0.55, (emitter.glowAlpha ?? 0.32) * lightScale),
        });
      }
    }

    // 6. Transient splash & portal flash bursts
    for (const flash of this.flashes) {
      const t = flash.age / flash.duration;
      const fade = (1 - t) * (1 - t);
      const fx = flash.x - origin.x;
      const fy = flash.y - origin.y;
      const d = Math.round(flash.radius * 2 * (0.8 + 0.35 * t));
      cutouts.push({ x: fx, y: fy, diameter: d });
      if (lightScale > 0.01) {
        glows.push({
          x: fx,
          y: fy,
          diameter: d,
          tint: flash.color,
          alpha: Math.min(0.65, flash.alpha * fade * lightScale),
        });
      }
    }

    // Draw dark obsidian/biome mood veil (skip if room already runs WAMP's native dark lighting).
    const showVeil = !input.hasNativeDarkLighting && effectiveMood > 0.01;
    veil.setVisible(showVeil);
    if (showVeil) {
      const moodTint = resolveMoodDarkTint(room.background);
      const ambientAlpha = Math.min(0.76, effectiveMood * 0.84);
      veil.clear();
      veil.fill(moodTint, ambientAlpha, 0, 0, ROOM_PX_WIDTH, ROOM_PX_HEIGHT);
      if (cutouts.length > 0) {
        veil.beginDraw();
        for (const c of cutouts) {
          cutoutStamp.setDisplaySize(c.diameter, c.diameter);
          veil.batchDraw(cutoutStamp, c.x - c.diameter * 0.5, c.y - c.diameter * 0.5);
        }
        veil.endDraw(true);
      }
    }

    // Draw additive colored light spill overlay.
    const showGlow = lightScale > 0.01 && glows.length > 0;
    if (this.glowOverlayDirty) {
      glow.clear();
      this.glowOverlayDirty = false;
    }
    glow.setVisible(showGlow);
    if (showGlow) {
      glow.beginDraw();
      for (const gl of glows) {
        glowStamp.setDisplaySize(gl.diameter, gl.diameter);
        glowStamp.setAlpha(gl.alpha);
        glowStamp.setTint(gl.tint);
        glow.batchDraw(glowStamp, gl.x - gl.diameter * 0.5, gl.y - gl.diameter * 0.5);
      }
      glow.endDraw();
      this.glowOverlayDirty = true;
    }
  }
}
