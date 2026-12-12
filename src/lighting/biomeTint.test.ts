import { describe, expect, it } from 'vitest';
import { DEFAULT_BIOME_DARK_TINT, resolveBiomeAmbientMotes, resolveBiomeDarkTint } from './biomeTint';

describe('biome atmosphere tint and motes', () => {
  it('preserves default background tint when backgroundId is omitted', () => {
    expect(resolveBiomeDarkTint(undefined)).toBe(DEFAULT_BIOME_DARK_TINT);
  });

  it('returns biome-tuned nocturnal dark tints for built-in backgrounds', () => {
    expect(resolveBiomeDarkTint('forest')).toBe(0x07120e);
    expect(resolveBiomeDarkTint('spooky_moon')).toBe(0x0a0d1c);
    expect(resolveBiomeDarkTint('desert')).toBe(0x160d09);
    expect(resolveBiomeDarkTint('cave')).toBe(0x071016);
    expect(resolveBiomeDarkTint('none')).toBe(0x080a12);
  });

  it('returns ambient mote configs only for named biomes and null for none/omitted', () => {
    expect(resolveBiomeAmbientMotes(undefined)).toBeNull();
    expect(resolveBiomeAmbientMotes('none')).toBeNull();
    expect(resolveBiomeAmbientMotes('solid:#112233')).toBeNull();
    const forestMotes = resolveBiomeAmbientMotes('forest');
    expect(forestMotes).not.toBeNull();
    expect(forestMotes?.count).toBeGreaterThan(0);
  });
});
