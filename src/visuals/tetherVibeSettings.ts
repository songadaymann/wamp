export type TetherVibePresetId = 'tether' | 'deep' | 'subtle' | 'off';

export interface TetherVibeSettings {
  enabled: boolean;
  preset: TetherVibePresetId;
  /** Dark obsidian/biome mood contrast veil (0..1). */
  atmosphereDepth: number;
  /** Real-time inverted rippled reflections inside static & dynamic water (0..1). */
  waterReflections: number;
  /** Razor-thin animated electric waterline & waterfall refraction shimmer (0..1). */
  waterlineGlow: number;
  /** Underwater RGB chromatic ripples & 3-layer drops/mist/glint splashes (0..1). */
  ripplesAndSplashes: number;
  /** Additive radial light spill around player, portals, fluids, and torches (0..1). */
  lightSpill: number;
  /** Warm drifting firefly / bioluminescent spore motes (0..1). */
  ambientMotes: number;
  /** Soft radial vignette, subtle scanlines, and phosphor CRT bezel glue (0..1). */
  crtAndVignette: number;
}

export const TETHER_VIBE_PRESETS: Record<TetherVibePresetId, TetherVibeSettings> = {
  tether: {
    enabled: true,
    preset: 'tether',
    atmosphereDepth: 0.56,
    waterReflections: 0.82,
    waterlineGlow: 0.92,
    ripplesAndSplashes: 0.94,
    lightSpill: 0.88,
    ambientMotes: 0.88,
    crtAndVignette: 0.44,
  },
  deep: {
    enabled: true,
    preset: 'deep',
    atmosphereDepth: 0.78,
    waterReflections: 0.96,
    waterlineGlow: 1.0,
    ripplesAndSplashes: 1.0,
    lightSpill: 1.0,
    ambientMotes: 1.0,
    crtAndVignette: 0.6,
  },
  subtle: {
    enabled: true,
    preset: 'subtle',
    atmosphereDepth: 0.22,
    waterReflections: 0.52,
    waterlineGlow: 0.62,
    ripplesAndSplashes: 0.68,
    lightSpill: 0.5,
    ambientMotes: 0.5,
    crtAndVignette: 0.2,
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
    crtAndVignette: 0,
  },
};

const STORAGE_KEY = 'wamp.tetherVibe.v1';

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
  const input = raw as Partial<TetherVibeSettings>;
  const preset = normalizePreset(input.preset);
  const presetDefaults = TETHER_VIBE_PRESETS[preset];
  const enabled = typeof input.enabled === 'boolean' ? input.enabled : preset !== 'off';
  return {
    enabled,
    preset,
    atmosphereDepth: clampUnit(input.atmosphereDepth, presetDefaults.atmosphereDepth),
    waterReflections: clampUnit(input.waterReflections, presetDefaults.waterReflections),
    waterlineGlow: clampUnit(input.waterlineGlow, presetDefaults.waterlineGlow),
    ripplesAndSplashes: clampUnit(input.ripplesAndSplashes, presetDefaults.ripplesAndSplashes),
    lightSpill: clampUnit(input.lightSpill, presetDefaults.lightSpill),
    ambientMotes: clampUnit(input.ambientMotes, presetDefaults.ambientMotes),
    crtAndVignette: clampUnit(input.crtAndVignette, presetDefaults.crtAndVignette),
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
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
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
