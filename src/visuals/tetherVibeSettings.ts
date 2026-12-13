export type TetherVibePresetId = 'tether' | 'deep' | 'subtle' | 'off';

export interface TetherVibeSettings {
  enabled: boolean;
  preset: TetherVibePresetId;
  /** Base dark obsidian/biome mood contrast veil, auto-scaled per room type (0..1). */
  atmosphereDepth: number;
  /** Real-time inverted rippled reflections inside static & dynamic water (0..1). */
  waterReflections: number;
  /** Razor-thin electric waterline (static/SPH water) & waterfall refraction shimmer (0..1). */
  waterlineGlow: number;
  /** Underwater RGB chromatic ripples & 3-layer drops/mist/glint splashes (0..1). */
  ripplesAndSplashes: number;
  /** Additive radial light spill around player, portals, fluids, and torches (0..1). */
  lightSpill: number;
  /** Warm drifting firefly / bioluminescent spore motes (0..1). */
  ambientMotes: number;
  /** Soft corner/edge radial vignette darkening (0..1). */
  vignette: number;
  /** Subtle CRT horizontal scanline texture (0..1). */
  crtScanlines: number;
}

export const TETHER_VIBE_PRESETS: Record<TetherVibePresetId, TetherVibeSettings> = {
  tether: {
    enabled: true,
    preset: 'tether',
    atmosphereDepth: 0.18,
    waterReflections: 0.76,
    waterlineGlow: 0.76,
    ripplesAndSplashes: 0.68,
    lightSpill: 0.48,
    ambientMotes: 0.4,
    vignette: 0.58,
    crtScanlines: 0.42,
  },
  deep: {
    enabled: true,
    preset: 'deep',
    atmosphereDepth: 0.42,
    waterReflections: 0.92,
    waterlineGlow: 0.96,
    ripplesAndSplashes: 0.92,
    lightSpill: 0.82,
    ambientMotes: 0.72,
    vignette: 0.72,
    crtScanlines: 0.56,
  },
  subtle: {
    enabled: true,
    preset: 'subtle',
    atmosphereDepth: 0.1,
    waterReflections: 0.56,
    waterlineGlow: 0.56,
    ripplesAndSplashes: 0.54,
    lightSpill: 0.3,
    ambientMotes: 0.26,
    vignette: 0.32,
    crtScanlines: 0.18,
  },
  off: {
    enabled: false,
    preset: 'off',
    atmosphereDepth: 0,
    waterReflections: 0,
    waterlineGlow: 0,
    ripplesAndSplashes: 0,
    lightSpill: 0,
    ambientMotes: 0,
    vignette: 0,
    crtScanlines: 0,
  },
};

const STORAGE_KEY = 'wamp.tetherVibe.v2';

function clampUnit(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function normalizePreset(value: unknown): TetherVibePresetId {
  if (value === 'tether' || value === 'deep' || value === 'subtle' || value === 'off') {
    return value;
  }
  return 'tether';
}

export function normalizeTetherVibeSettings(raw: unknown): TetherVibeSettings {
  const base = TETHER_VIBE_PRESETS.tether;
  if (!raw || typeof raw !== 'object') {
    return { ...base };
  }
  const input = raw as Partial<TetherVibeSettings> & { crtAndVignette?: number };
  const preset = normalizePreset(input.preset);
  const presetDefaults = TETHER_VIBE_PRESETS[preset];
  const enabled = typeof input.enabled === 'boolean' ? input.enabled : preset !== 'off';
  const legacyCrt = typeof input.crtAndVignette === 'number' ? input.crtAndVignette : undefined;
  return {
    enabled,
    preset,
    atmosphereDepth: clampUnit(input.atmosphereDepth, presetDefaults.atmosphereDepth),
    waterReflections: clampUnit(input.waterReflections, presetDefaults.waterReflections),
    waterlineGlow: clampUnit(input.waterlineGlow, presetDefaults.waterlineGlow),
    ripplesAndSplashes: clampUnit(input.ripplesAndSplashes, presetDefaults.ripplesAndSplashes),
    lightSpill: clampUnit(input.lightSpill, presetDefaults.lightSpill),
    ambientMotes: clampUnit(input.ambientMotes, presetDefaults.ambientMotes),
    vignette: clampUnit(input.vignette ?? legacyCrt, presetDefaults.vignette),
    crtScanlines: clampUnit(input.crtScanlines ?? legacyCrt, presetDefaults.crtScanlines),
  };
}

function loadInitialSettings(): TetherVibeSettings {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return { ...TETHER_VIBE_PRESETS.tether };
  }
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) return { ...TETHER_VIBE_PRESETS.tether };
    return normalizeTetherVibeSettings(JSON.parse(stored));
  } catch {
    return { ...TETHER_VIBE_PRESETS.tether };
  }
}

let currentSettings: TetherVibeSettings = loadInitialSettings();
const listeners = new Set<(settings: TetherVibeSettings) => void>();

function persistAndNotify(): void {
  if (typeof window !== 'undefined' && typeof window.localStorage === 'undefined') {
    // noop
  } else if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(currentSettings));
    } catch {
      // Ignore storage quota / privacy mode errors.
    }
  }
  const snapshot = { ...currentSettings };
  for (const listener of listeners) {
    listener(snapshot);
  }
}

export function getTetherVibeSettings(): TetherVibeSettings {
  return currentSettings;
}

export function setTetherVibeSettings(patch: Partial<TetherVibeSettings>): TetherVibeSettings {
  currentSettings = normalizeTetherVibeSettings({
    ...currentSettings,
    ...patch,
  });
  persistAndNotify();
  return { ...currentSettings };
}

export function applyTetherVibePreset(preset: TetherVibePresetId): TetherVibeSettings {
  currentSettings = { ...TETHER_VIBE_PRESETS[preset] };
  persistAndNotify();
  return { ...currentSettings };
}

export function subscribeTetherVibeSettings(
  listener: (settings: TetherVibeSettings) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
