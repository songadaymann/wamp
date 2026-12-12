export const DEFAULT_BIOME_DARK_TINT = 0x050505;

export interface BiomeAmbientMoteConfig {
  colors: readonly number[];
  count: number;
  riseSpeed: number;
  driftSpeed: number;
  size: number;
}

const BIOME_DARK_TINTS: Record<string, number> = {
  forest: 0x07120e,
  dark_forest: 0x06100d,
  jungle_vines: 0x06120c,
  spooky_moon: 0x0a0d1c,
  spooky_mountain: 0x0b0d1b,
  aurora: 0x070f1d,
  cave: 0x071016,
  desert: 0x160d09,
  meadow: 0x081114,
  grassland: 0x081112,
  mountains: 0x090e18,
};

const BIOME_AMBIENT_MOTES: Record<string, BiomeAmbientMoteConfig> = {
  forest: { colors: [0xd8ff8a, 0x9fffe5], count: 10, riseSpeed: -7, driftSpeed: 0.75, size: 2 },
  dark_forest: { colors: [0xc6ff7a, 0x7de5ff], count: 12, riseSpeed: -8, driftSpeed: 0.8, size: 2 },
  jungle_vines: { colors: [0xc8ff90, 0xffe599], count: 10, riseSpeed: -6, driftSpeed: 0.7, size: 2 },
  spooky_moon: { colors: [0x9deaff, 0xc7b8ff], count: 10, riseSpeed: -5, driftSpeed: 0.6, size: 2 },
  spooky_mountain: { colors: [0xb4c6ff, 0x9deaff], count: 9, riseSpeed: -5, driftSpeed: 0.65, size: 1 },
  aurora: { colors: [0x7de5ff, 0x8ef5a8, 0xd8a8ff], count: 12, riseSpeed: -6, driftSpeed: 0.85, size: 2 },
  cave: { colors: [0x8ed6e6, 0xc7f0ff], count: 9, riseSpeed: -4, driftSpeed: 0.5, size: 1 },
  desert: { colors: [0xffd27a, 0xffad42], count: 10, riseSpeed: -9, driftSpeed: 1.1, size: 1 },
  meadow: { colors: [0xffe9b5, 0xffcde0], count: 10, riseSpeed: 5, driftSpeed: 0.85, size: 2 },
  grassland: { colors: [0xffe9b5, 0xffffff], count: 8, riseSpeed: 4, driftSpeed: 0.75, size: 1 },
  mountains: { colors: [0xe6f3ff, 0xbddfff], count: 9, riseSpeed: 6, driftSpeed: 0.9, size: 1 },
};

export function resolveBiomeDarkTint(backgroundId: string | null | undefined): number {
  if (backgroundId === undefined) {
    return DEFAULT_BIOME_DARK_TINT;
  }
  if (!backgroundId || backgroundId === 'none') {
    return 0x080a12;
  }
  return BIOME_DARK_TINTS[backgroundId] ?? 0x080a12;
}

export function resolveBiomeAmbientMotes(backgroundId: string | null | undefined): BiomeAmbientMoteConfig | null {
  if (!backgroundId || backgroundId === 'none') {
    return null;
  }
  return BIOME_AMBIENT_MOTES[backgroundId] ?? null;
}
