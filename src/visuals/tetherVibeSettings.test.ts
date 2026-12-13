import { describe, expect, it } from 'vitest';
import {
  applyTetherVibePreset,
  getTetherVibeSettings,
  normalizeTetherVibeSettings,
  setTetherVibeSettings,
  subscribeTetherVibeSettings,
  TETHER_VIBE_PRESETS,
} from './tetherVibeSettings';

describe('tetherVibeSettings', () => {
  it('defaults to the enabled tether preset, clamps slider values, and migrates legacy crtAndVignette', () => {
    const normalized = normalizeTetherVibeSettings({
      preset: 'deep',
      atmosphereDepth: 2.5,
      waterReflections: -0.4,
      vignette: Number.NaN,
      crtAndVignette: 0.52,
    });

    expect(normalized.enabled).toBe(true);
    expect(normalized.preset).toBe('deep');
    expect(normalized.atmosphereDepth).toBe(1);
    expect(normalized.waterReflections).toBe(0);
    expect(normalized.vignette).toBe(TETHER_VIBE_PRESETS.deep.vignette);
    expect(normalized.crtScanlines).toBe(0.52);
  });

  it('switches presets cleanly and notifies subscribers', () => {
    const seen: string[] = [];
    const unsubscribe = subscribeTetherVibeSettings((next) => {
      seen.push(`${next.preset}:${next.enabled}`);
    });

    applyTetherVibePreset('off');
    expect(getTetherVibeSettings().enabled).toBe(false);
    expect(getTetherVibeSettings().atmosphereDepth).toBe(0);
    expect(getTetherVibeSettings().vignette).toBe(0);
    expect(getTetherVibeSettings().crtScanlines).toBe(0);

    setTetherVibeSettings({ enabled: true, waterReflections: 0.9, crtScanlines: 0.3 });
    expect(getTetherVibeSettings().enabled).toBe(true);
    expect(getTetherVibeSettings().waterReflections).toBe(0.9);
    expect(getTetherVibeSettings().crtScanlines).toBe(0.3);

    applyTetherVibePreset('tether');
    expect(getTetherVibeSettings().preset).toBe('tether');
    expect(seen).toEqual(['off:false', 'off:true', 'tether:true']);

    unsubscribe();
  });
});
