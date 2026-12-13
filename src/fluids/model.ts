export const FLUID_EMPTY = 0 as const;
export const FLUID_WATER = 1 as const;
export const FLUID_ACID = 2 as const;
export const FLUID_LAVA = 3 as const;

export type FluidType =
  | typeof FLUID_EMPTY
  | typeof FLUID_WATER
  | typeof FLUID_ACID
  | typeof FLUID_LAVA;

export type NonEmptyFluidType = Exclude<FluidType, typeof FLUID_EMPTY>;

export interface FluidParticle {
  active: boolean;
  type: NonEmptyFluidType;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  portalCooldownSec: number;
}

export interface FluidRegionSample {
  waterFill: number;
  acidFill: number;
  lavaFill: number;
  totalFill: number;
  dominantType: FluidType;
  /** Average fluid velocity inside the sampled region (drives currents & buoyancy drag). */
  flowVx: number;
  flowVy: number;
  particleCount: number;
}

export interface FluidSolidRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Optional surface carry velocity (moving platforms). */
  vx?: number;
  vy?: number;
}

export interface FluidTriangleSolid {
  anchorX: number;
  anchorY: number;
  legX: number;
  legY: number;
}

export interface FluidDisplacerRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  vx?: number;
  vy?: number;
}

export interface FluidForceZone {
  left: number;
  right: number;
  top: number;
  bottom: number;
  kind: 'wind' | 'bounce' | 'conveyor' | 'tornado';
  fx: number;
  fy: number;
}

export interface FluidStepEnvironment {
  /** Unit gravity vector (defaults to { x: 0, y: 1 }). */
  gravity?: { x: number; y: number };
  /** Active dynamic solid blockers (closed doors, switch blocks, brick boxes, moving platforms, cages). */
  solidRects?: readonly FluidSolidRect[];
  /** Active triangle ramps that funnel liquid smoothly along diagonal slopes. */
  triangles?: readonly FluidTriangleSolid[];
  /** Softly displacing buoyant objects (crates) that nudge water upward without jamming shafts. */
  displacers?: readonly FluidDisplacerRect[];
  /** Active force zones (bounce pads, springs, wind, conveyors, tornados). */
  forceZones?: readonly FluidForceZone[];
}

interface FluidRgb {
  r: number;
  g: number;
  b: number;
}

export interface FluidMetaballPalette {
  rim: FluidRgb;
  body: FluidRgb;
  deep: FluidRgb;
  glow: FluidRgb;
  specular: FluidRgb;
  bodyHex: string;
  rimHex: string;
}

export const FLUID_PALETTES: Record<NonEmptyFluidType, FluidMetaballPalette> = {
  [FLUID_WATER]: {
    rim: { r: 214, g: 248, b: 255 },
    body: { r: 54, g: 168, b: 255 },
    deep: { r: 24, g: 108, b: 218 },
    glow: { r: 80, g: 196, b: 255 },
    specular: { r: 240, g: 253, b: 255 },
    bodyHex: '#36a8ff',
    rimHex: '#d6f8ff',
  },
  [FLUID_ACID]: {
    rim: { r: 226, g: 255, b: 160 },
    body: { r: 80, g: 232, b: 84 },
    deep: { r: 30, g: 158, b: 52 },
    glow: { r: 108, g: 245, b: 96 },
    specular: { r: 244, g: 255, b: 205 },
    bodyHex: '#50e854',
    rimHex: '#e2ffa0',
  },
  [FLUID_LAVA]: {
    rim: { r: 255, g: 238, b: 132 },
    body: { r: 255, g: 102, b: 36 },
    deep: { r: 198, g: 38, b: 18 },
    glow: { r: 255, g: 134, b: 48 },
    specular: { r: 255, g: 250, b: 200 },
    bodyHex: '#ff6624',
    rimHex: '#ffee84',
  },
};
