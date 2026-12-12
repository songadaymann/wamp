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

type MoteTuple = readonly [readonly number[], number, number, number, number];
const BIOME_AMBIENT_MOTES: Record<string, MoteTuple> = {
  forest: [[0xd8ff8a, 0x9fffe5], 10, -7, 0.75, 2],
  dark_forest: [[0xc6ff7a, 0x7de5ff], 12, -8, 0.8, 2],
  jungle_vines: [[0xc8ff90, 0xffe599], 10, -6, 0.7, 2],
  spooky_moon: [[0x9deaff, 0xc7b8ff], 10, -5, 0.6, 2],
  spooky_mountain: [[0xb4c6ff, 0x9deaff], 9, -5, 0.65, 1],
  aurora: [[0x7de5ff, 0x8ef5a8, 0xd8a8ff], 12, -6, 0.85, 2],
  cave: [[0x8ed6e6, 0xc7f0ff], 9, -4, 0.5, 1],
  desert: [[0xffd27a, 0xffad42], 10, -9, 1.1, 1],
  meadow: [[0xffe9b5, 0xffcde0], 10, 5, 0.85, 2],
  grassland: [[0xffe9b5, 0xffffff], 8, 4, 0.75, 1],
  mountains: [[0xe6f3ff, 0xbddfff], 9, 6, 0.9, 1],
};

export function resolveBiomeDarkTint(backgroundId: string | null | undefined): number {
  if (backgroundId === undefined) return DEFAULT_BIOME_DARK_TINT;
  return (backgroundId && backgroundId !== 'none' ? BIOME_DARK_TINTS[backgroundId] : undefined) ?? 0x080a12;
}

export function resolveBiomeAmbientMotes(backgroundId: string | null | undefined): BiomeAmbientMoteConfig | null {
  const entry = backgroundId && backgroundId !== 'none' ? BIOME_AMBIENT_MOTES[backgroundId] : undefined;
  if (!entry) return null;
  return { colors: entry[0], count: entry[1], riseSpeed: entry[2], driftSpeed: entry[3], size: entry[4] };
}
