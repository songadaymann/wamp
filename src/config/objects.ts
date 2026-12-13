import type { LightEmissionConfig } from '../lighting/model';
import { LOST_SONG_OBJECT_ID } from '../lostSongs/model';
import {
  getCustomSpriteCategory,
  isCustomSpriteObjectId,
  type CustomSpriteKind,
} from '../customSprites/model';
import { GHOST_OBJECT_ID } from '../enemies/ghost';
import {
  POLICE_PATROLMAN_OBJECT_ID,
  POLICEWOMAN_OBJECT_ID,
  isPoliceEnemyObjectId,
  type PoliceBehaviorMode,
} from '../enemies/policeEnemy';
import { SWORDSMAN_AI_OBJECT_ID } from '../enemies/swordsmanAi';
import type { SwordsmanDefeatMode, SwordsmanObjectiveMode } from '../enemies/swordsmanObjectives';
import {
  JIMOTHY_OBJECT_ID,
  isNpcObjectId,
  type NpcMode,
} from '../npcs/model';
import { TILE_SIZE, type LayerName } from './room';
import { ROLLING_BALL_COLUMNS, ROLLING_BALL_FRAME_SIZE, ROLLING_BALL_OBJECT_ID, ROLLING_BALL_ROWS } from './rollingBall';
import { TRIANGLE_PIECE_OBJECT_ID } from './trianglePiece';
import {
  FIRE_BIG_LIGHT_EMISSION,
  FIRE_LIGHT_EMISSION,
  LAVA_OBJECT_LIGHT_EMISSION,
} from './tilesets';

const BOYGAME_TORCH_LIGHT_EMISSION = Object.freeze({
  offsetY: -2,
  revealRadiusPx: 25,
  glowRadiusPx: 37,
  glowColor: 0x9bbc0f,
  glowAlpha: 0.52,
  flicker: {
    radiusAmplitude: 0.06,
    alphaAmplitude: 0.08,
    speedHz: 1.25,
  },
} satisfies LightEmissionConfig);

// ══════════════════════════════════════
// GAME OBJECTS (enemies, collectibles, hazards, decorations)
// ══════════════════════════════════════

export type ObjectCategory = 'collectible' | 'hazard' | 'enemy' | 'npc' | 'platform' | 'decoration' | 'interactive';
export type ObjectInteraction = 'pushable';
export const DECORATION_PALETTE_GROUPS = ['vines', 'trees', 'plants', 'rocks', 'props', 'sky'] as const;
export const VINE_PALETTE_SUBGROUPS = ['large', 'sprigs'] as const;
export const TREE_PALETTE_SUBGROUPS = ['woodland', 'tropical', 'blossom', 'bonsai', 'winter', 'classic'] as const;
export const TREE_PALETTE_FAMILIES = [
  'basic',
  'birch',
  'oak',
  'weeping-willow',
  'bamboo',
  'coconut',
  'palm',
  'sakura',
  'bonsai',
  'bonsai-sakura',
  'winter',
  'classic',
] as const;
export type DecorationPaletteGroup = (typeof DECORATION_PALETTE_GROUPS)[number];
export type VinePaletteSubgroup = (typeof VINE_PALETTE_SUBGROUPS)[number];
export type TreePaletteSubgroup = (typeof TREE_PALETTE_SUBGROUPS)[number];
export type TreePaletteFamily = (typeof TREE_PALETTE_FAMILIES)[number];
export type DecorationPaletteSubgroup = VinePaletteSubgroup | TreePaletteSubgroup;

export interface GameObjectConfig {
  id: string;
  name: string;
  category: ObjectCategory;
  path: string;
  /** width of a single frame in pixels */
  frameWidth: number;
  /** height of a single frame in pixels */
  frameHeight: number;
  /** total frames in the spritesheet (0 or 1 = static image) */
  frameCount: number;
  /** frames per second for animation */
  fps: number;
  /** explicit animation frame order, when it should not just be 0..frameCount-1 */
  animationFrames?: number[];
  /** frame to show for non-animated placement/preview rendering */
  defaultFrame?: number;
  /** horizontal direction the unflipped sprite art naturally faces */
  facingDirection?: 'left' | 'right';
  /** collision body width (0 = no collision / decoration) */
  bodyWidth: number;
  /** collision body height (0 = no collision / decoration) */
  bodyHeight: number;
  /** explicit collision body offset inside the frame */
  bodyOffsetX?: number;
  /** explicit collision body offset inside the frame */
  bodyOffsetY?: number;
  /** visual scale applied when drawing this object's sprite */
  displayScale?: number;
  /** visual x offset applied when drawing this object's sprite */
  displayOffsetX?: number;
  /** visual y offset applied when drawing this object's sprite */
  displayOffsetY?: number;
  /** optional editor preview width override */
  previewWidth?: number;
  /** optional editor preview height override */
  previewHeight?: number;
  /** optional editor preview x offset inside the frame */
  previewOffsetX?: number;
  /** optional editor preview y offset inside the frame */
  previewOffsetY?: number;
  /** align placement to the preview bounds rather than the full frame box */
  placeUsingPreviewBounds?: boolean;
  /** behavior hint for runtime object logic */
  behavior: 'static' | 'patrol' | 'fly' | 'bounce' | 'animated' | 'shooter';
  /** Personal exploration pickups can be excluded from room objective counts. */
  countsTowardGoals?: boolean;
  /** optional runtime interaction capability shared across object categories */
  interaction?: ObjectInteraction;
  /** allows the player to climb this object like a ladder */
  climbable?: boolean;
  /** terrain-layer overlap supplies the existing swimming environment */
  swimmable?: boolean;
  /** first-level editor grouping used inside the built-in Deco palette */
  decorationPaletteGroup?: DecorationPaletteGroup;
  /** optional second-level grouping for large decoration families */
  decorationPaletteSubgroup?: DecorationPaletteSubgroup;
  /** exact tree family used by the third-level Trees palette filter */
  treePaletteFamily?: TreePaletteFamily;
  /** kind marker for object configs generated from custom sprite definitions */
  customSpriteKind?: CustomSpriteKind | null;
  /** false for actors that keep overlap bodies but pass through terrain and solid objects */
  collidesWithWorld?: boolean;
  /** optional emissive lighting behavior for dark rooms */
  lightEmission?: LightEmissionConfig;
  /** short tooltip description for the editor palette */
  description: string;
}

export const PRESSURE_PLATE_TARGET_OBJECT_IDS = [
  'door_locked',
  'door_metal',
  'cage',
  'treasure_chest',
  'trapdoor_locked',
  'trapdoor_metal',
  'barricade',
  'blast_door',
  'door_locked_narrow',
  'door_metal_narrow',
  'wooden_bridge',
] as const;

export type PressurePlateTargetObjectId = (typeof PRESSURE_PLATE_TARGET_OBJECT_IDS)[number];
export const CONTAINER_OBJECT_IDS = ['cage', 'treasure_chest', 'brick_box', 'crate'] as const;
export type ContainerObjectId = (typeof CONTAINER_OBJECT_IDS)[number];
export const MOVING_PLATFORM_OBJECT_ID = 'moving_platform';
export const MOVING_PLATFORM_ENDPOINT_OBJECT_ID = 'moving_platform_endpoint';
export const PORTAL_A_OBJECT_ID = 'portal_a' as const;
export const PORTAL_B_OBJECT_ID = 'portal_b' as const;
export const PORTAL_GUN_OBJECT_ID = 'portal_gun' as const;
export const FLUID_SENSOR_OBJECT_ID = 'fluid_sensor' as const;
export const PHASE_FIZZLER_OBJECT_ID = 'phase_fizzler' as const;
export const PORTAL_OBJECT_IDS = [
  PORTAL_A_OBJECT_ID,
  PORTAL_B_OBJECT_ID,
] as const;
export type PortalObjectId = (typeof PORTAL_OBJECT_IDS)[number];
export const BLOCK_SWITCH_OBJECT_ID = 'block_switch' as const;
export const SWITCH_BLOCK_ON_OBJECT_ID = 'switch_block_on' as const;
export const SWITCH_BLOCK_OFF_OBJECT_ID = 'switch_block_off' as const;
export const BLOCK_SWITCH_RED_ACTIVE_TEXTURE_KEY = 'block_switch_red_active' as const;
export const BLOCK_SWITCH_ACTIVE_TEXTURES = [
  {
    key: BLOCK_SWITCH_RED_ACTIVE_TEXTURE_KEY,
    path: 'assets/objects/switch-block-red-active.png',
  },
] as const;

const JUNGLE_CLIMBING_VINE_OBJECTS: GameObjectConfig[] = [
  { id: 'jungle_climbing_vine_1', name: 'Climbing Vine A', category: 'interactive', path: 'assets/objects/jungle/pixelina/climbing-vine-1.png', frameWidth: 16, frameHeight: 64, frameCount: 1, fps: 0, bodyWidth: 16, bodyHeight: 60, bodyOffsetX: 0, bodyOffsetY: 4, behavior: 'static', climbable: true, description: 'A thin climbable jungle vine assembled from repeating Pixelina segments.' },
  { id: 'jungle_climbing_vine_2', name: 'Climbing Vine B', category: 'interactive', path: 'assets/objects/jungle/pixelina/climbing-vine-2.png', frameWidth: 16, frameHeight: 64, frameCount: 1, fps: 0, bodyWidth: 16, bodyHeight: 60, bodyOffsetX: 0, bodyOffsetY: 4, behavior: 'static', climbable: true, description: 'A winding climbable jungle vine assembled from repeating Pixelina segments.' },
  { id: 'jungle_climbing_vine_3', name: 'Climbing Vine C', category: 'interactive', path: 'assets/objects/jungle/pixelina/climbing-vine-3.png', frameWidth: 16, frameHeight: 64, frameCount: 1, fps: 0, bodyWidth: 16, bodyHeight: 60, bodyOffsetX: 0, bodyOffsetY: 4, behavior: 'static', climbable: true, description: 'A leafy climbable jungle vine assembled from repeating Pixelina segments.' },
  { id: 'jungle_climbing_vine_4', name: 'Climbing Vine D', category: 'interactive', path: 'assets/objects/jungle/pixelina/climbing-vine-4.png', frameWidth: 16, frameHeight: 64, frameCount: 1, fps: 0, bodyWidth: 16, bodyHeight: 60, bodyOffsetX: 0, bodyOffsetY: 4, behavior: 'static', climbable: true, description: 'A flowering climbable jungle vine assembled from repeating Pixelina segments.' },
  { id: 'jungle_climbing_vine_5', name: 'Climbing Vine E', category: 'interactive', path: 'assets/objects/jungle/pixelina/climbing-vine-5.png', frameWidth: 16, frameHeight: 64, frameCount: 1, fps: 0, bodyWidth: 16, bodyHeight: 60, bodyOffsetX: 0, bodyOffsetY: 4, behavior: 'static', climbable: true, description: 'A dense climbable jungle vine assembled from repeating Pixelina segments.' },
  { id: 'jungle_climbing_vine_6', name: 'Climbing Vine F', category: 'interactive', path: 'assets/objects/jungle/pixelina/climbing-vine-6.png', frameWidth: 17, frameHeight: 94, frameCount: 1, fps: 0, bodyWidth: 17, bodyHeight: 90, bodyOffsetX: 0, bodyOffsetY: 4, behavior: 'static', climbable: true, description: 'A long broad-leaf climbable vine using Pixelina top, middle, and bottom segments.' },
];

const JUNGLE_VINE_DECORATION_OBJECTS: GameObjectConfig[] = [
  { id: 'jungle_hanging_creepers', name: 'Hanging Jungle Creepers', category: 'decoration', path: 'assets/objects/jungle/pixelina/hanging-creepers.png', frameWidth: 77, frameHeight: 55, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'vines', decorationPaletteSubgroup: 'large', description: 'A wide curtain of hanging moss and creepers.' },
  { id: 'jungle_loop_vine', name: 'Looping Jungle Vine', category: 'decoration', path: 'assets/objects/jungle/pixelina/loop-vine.png', frameWidth: 146, frameHeight: 50, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'vines', decorationPaletteSubgroup: 'large', description: 'A long looping vine for ceilings and broad foreground spans.' },
  { id: 'jungle_vine_sprig_1', name: 'Jungle Vine Sprig A', category: 'decoration', path: 'assets/objects/jungle/lunardrift/vines_swing_1.png', frameWidth: 16, frameHeight: 17, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'vines', decorationPaletteSubgroup: 'sprigs', description: 'Small modular LunarDrift vine sprig.' },
  { id: 'jungle_vine_sprig_2', name: 'Jungle Vine Sprig B', category: 'decoration', path: 'assets/objects/jungle/lunardrift/vines_swing_2.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'vines', decorationPaletteSubgroup: 'sprigs', description: 'Small modular LunarDrift vine sprig.' },
  { id: 'jungle_vine_sprig_3', name: 'Jungle Vine Sprig C', category: 'decoration', path: 'assets/objects/jungle/lunardrift/vines_swing_3.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'vines', decorationPaletteSubgroup: 'sprigs', description: 'Small modular LunarDrift vine sprig.' },
  { id: 'jungle_vine_sprig_4', name: 'Jungle Vine Sprig D', category: 'decoration', path: 'assets/objects/jungle/lunardrift/vines_swing_4.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'vines', decorationPaletteSubgroup: 'sprigs', description: 'Small modular LunarDrift vine sprig.' },
  { id: 'jungle_vine_sprig_5', name: 'Jungle Vine Sprig E', category: 'decoration', path: 'assets/objects/jungle/lunardrift/vines_swing_5.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'vines', decorationPaletteSubgroup: 'sprigs', description: 'Small modular LunarDrift vine sprig.' },
  { id: 'jungle_vine_sprig_6', name: 'Jungle Vine Sprig F', category: 'decoration', path: 'assets/objects/jungle/lunardrift/vines_swing_6.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'vines', decorationPaletteSubgroup: 'sprigs', description: 'Small modular LunarDrift vine sprig.' },
  { id: 'jungle_vine_sprig_7', name: 'Jungle Vine Sprig G', category: 'decoration', path: 'assets/objects/jungle/lunardrift/vines_swing_7.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'vines', decorationPaletteSubgroup: 'sprigs', description: 'Small modular LunarDrift vine sprig.' },
];

type DevkiddTreeFamilyConfig = {
  id: Exclude<TreePaletteFamily, 'classic'>;
  name: string;
  subgroup: Exclude<TreePaletteSubgroup, 'classic'>;
  count: number;
  frameWidth: number;
  frameHeight: number;
  groundOffsetY: number;
};

const DEVKIDD_TREE_FAMILIES: readonly DevkiddTreeFamilyConfig[] = [
  { id: 'basic', name: 'Basic Tree', subgroup: 'woodland', count: 20, frameWidth: 176, frameHeight: 208, groundOffsetY: 12 },
  { id: 'birch', name: 'Birch', subgroup: 'woodland', count: 20, frameWidth: 192, frameHeight: 240, groundOffsetY: 13 },
  { id: 'oak', name: 'Oak', subgroup: 'woodland', count: 20, frameWidth: 192, frameHeight: 240, groundOffsetY: 13 },
  { id: 'weeping-willow', name: 'Weeping Willow', subgroup: 'woodland', count: 20, frameWidth: 192, frameHeight: 240, groundOffsetY: 11 },
  { id: 'bamboo', name: 'Bamboo', subgroup: 'tropical', count: 20, frameWidth: 192, frameHeight: 240, groundOffsetY: 13 },
  { id: 'coconut', name: 'Coconut Tree', subgroup: 'tropical', count: 20, frameWidth: 176, frameHeight: 208, groundOffsetY: 12 },
  { id: 'palm', name: 'Palm Tree', subgroup: 'tropical', count: 20, frameWidth: 176, frameHeight: 208, groundOffsetY: 12 },
  { id: 'sakura', name: 'Sakura', subgroup: 'blossom', count: 20, frameWidth: 208, frameHeight: 240, groundOffsetY: 9 },
  { id: 'bonsai', name: 'Bonsai', subgroup: 'bonsai', count: 21, frameWidth: 192, frameHeight: 255, groundOffsetY: 12 },
  { id: 'bonsai-sakura', name: 'Sakura Bonsai', subgroup: 'bonsai', count: 20, frameWidth: 192, frameHeight: 240, groundOffsetY: 11 },
  { id: 'winter', name: 'Winter Tree', subgroup: 'winter', count: 20, frameWidth: 192, frameHeight: 240, groundOffsetY: 13 },
];

const DEVKIDD_TREE_DECORATION_OBJECTS: GameObjectConfig[] = DEVKIDD_TREE_FAMILIES.flatMap(
  (family) => Array.from({ length: family.count }, (_, index) => {
    const variant = index + 1;
    const variantLabel = String(variant).padStart(2, '0');
    const displayScale = 0.5;
    return {
      id: `tree_pack_${family.id.replace(/-/g, '_')}_${variantLabel}`,
      name: `${family.name} ${variantLabel}`,
      category: 'decoration',
      path: `assets/objects/trees/devkidd/${family.id}/tree-${variantLabel}.png`,
      frameWidth: family.frameWidth,
      frameHeight: family.frameHeight,
      frameCount: 1,
      fps: 0,
      bodyWidth: 0,
      bodyHeight: 0,
      displayScale,
      displayOffsetX: -family.frameWidth * (1 - displayScale) * 0.5,
      displayOffsetY: family.frameHeight * (1 - displayScale) * 0.5 + family.groundOffsetY,
      behavior: 'static',
      decorationPaletteGroup: 'trees',
      decorationPaletteSubgroup: family.subgroup,
      treePaletteFamily: family.id,
      description: `Non-colliding ${family.name.toLowerCase()} decoration from the Devkidd tree pack.`,
    } satisfies GameObjectConfig;
  }),
);
export const SWITCH_BLOCK_OBJECT_IDS = [
  SWITCH_BLOCK_ON_OBJECT_ID,
  SWITCH_BLOCK_OFF_OBJECT_ID,
] as const;
export type SwitchBlockObjectId = (typeof SWITCH_BLOCK_OBJECT_IDS)[number];

export const GAME_OBJECTS: GameObjectConfig[] = [
  // ── Collectibles ──
  { id: LOST_SONG_OBJECT_ID, name: 'Lost Song', category: 'collectible', path: 'assets/objects/lost_song.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 14, bodyHeight: 10, countsTowardGoals: false, behavior: 'static', description: 'Hide one golden cassette per room cell for explorers. Found once per player, across the world. Excluded from room goals and score; your own rooms do not count.' },
  { id: 'coin_gold',   name: 'Gold Coin',   category: 'collectible', path: 'assets/objects/coin_gold.png',   frameWidth: 16, frameHeight: 16, frameCount: 8,  fps: 10, bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Collect for points. Disappears on contact.' },
  { id: 'coin_silver', name: 'Silver Coin', category: 'collectible', path: 'assets/objects/coin_silver.png', frameWidth: 16, frameHeight: 16, frameCount: 8,  fps: 10, bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Collect for points. Worth less than gold.' },
  { id: 'gem',         name: 'Gem',         category: 'collectible', path: 'assets/objects/gem.png',         frameWidth: 16, frameHeight: 16, frameCount: 5,  fps: 8,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Premium collectible. High point value.' },
  { id: 'blue_gem',    name: 'Blue Gem',    category: 'collectible', path: 'assets/objects/blue_gem.png',    frameWidth: 16, frameHeight: 16, frameCount: 8,  fps: 8,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Blue gemstone collectible. High point value.' },
  { id: 'orange_gem',  name: 'Orange Gem',  category: 'collectible', path: 'assets/objects/orange_gem.png',  frameWidth: 16, frameHeight: 16, frameCount: 4,  fps: 8,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Orange gemstone collectible. High point value.' },
  { id: 'red_gem',     name: 'Red Gem',     category: 'collectible', path: 'assets/objects/red_gem.png',     frameWidth: 16, frameHeight: 16, frameCount: 4,  fps: 8,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Red gemstone collectible. High point value.' },
  { id: 'black_pearl', name: 'Black Pearl', category: 'collectible', path: 'assets/objects/black_pearl.png', frameWidth: 16, frameHeight: 16, frameCount: 4,  fps: 8,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Rare pearl collectible. High point value.' },
  { id: 'crown',       name: 'Crown',       category: 'collectible', path: 'assets/objects/crown.png',       frameWidth: 16, frameHeight: 16, frameCount: 8,  fps: 8,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Royal treasure collectible. High point value.' },
  { id: 'ring',        name: 'Ring',        category: 'collectible', path: 'assets/objects/ring.png',        frameWidth: 16, frameHeight: 16, frameCount: 4,  fps: 8,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Treasure ring collectible.' },
  { id: 'star',        name: 'Star',        category: 'collectible', path: 'assets/objects/star.png',        frameWidth: 16, frameHeight: 16, frameCount: 8,  fps: 8,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Bright star collectible. High point value.' },
  { id: 'heart',       name: 'Heart',       category: 'collectible', path: 'assets/objects/heart.png',       frameWidth: 16, frameHeight: 16, frameCount: 8,  fps: 8,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Restores health on pickup.' },
  { id: 'key',         name: 'Key',         category: 'collectible', path: 'assets/objects/key.png',         frameWidth: 16, frameHeight: 16, frameCount: 8,  fps: 8,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Unlocks matching lock gates.' },
  { id: 'health_potion', name: 'Health Potion', category: 'collectible', path: 'assets/objects/health_potion.png', frameWidth: 16, frameHeight: 16, frameCount: 8, fps: 8, bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Red potion collectible.' },
  { id: 'mana_potion', name: 'Mana Potion', category: 'collectible', path: 'assets/objects/mana_potion.png', frameWidth: 16, frameHeight: 16, frameCount: 8, fps: 8, bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Blue potion collectible.' },
  { id: 'mushroom',    name: 'Mushroom',    category: 'collectible', path: 'assets/objects/mushroom.png',    frameWidth: 16, frameHeight: 16, frameCount: 8,  fps: 8,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Mushroom collectible.' },
  { id: 'egg',         name: 'Egg',         category: 'collectible', path: 'assets/objects/egg.png',         frameWidth: 16, frameHeight: 16, frameCount: 8,  fps: 8,  animationFrames: [0, 1, 2, 3], bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Egg collectible.' },
  { id: 'bone',        name: 'Bone',        category: 'collectible', path: 'assets/objects/bone.png',        frameWidth: 16, frameHeight: 16, frameCount: 8,  fps: 8,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Bone collectible.' },
  { id: 'book',        name: 'Book',        category: 'collectible', path: 'assets/objects/book.png',        frameWidth: 16, frameHeight: 16, frameCount: 8,  fps: 8,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Book collectible.' },
  { id: 'scroll',      name: 'Scroll',      category: 'collectible', path: 'assets/objects/scroll.png',      frameWidth: 16, frameHeight: 16, frameCount: 8,  fps: 8,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Scroll collectible.' },
  { id: 'skull',       name: 'Skull',       category: 'collectible', path: 'assets/objects/skull.png',       frameWidth: 16, frameHeight: 16, frameCount: 8,  fps: 8,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Skull collectible.' },
  { id: 'bomb_pickup', name: 'Bomb Pickup', category: 'collectible', path: 'assets/objects/bomb_pickup.png', frameWidth: 16, frameHeight: 16, frameCount: 8,  fps: 8,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Bomb-shaped collectible. Safe to pick up.' },
  { id: 'apple',       name: 'Apple',       category: 'collectible', path: 'assets/objects/apple.png',       frameWidth: 16, frameHeight: 16, frameCount: 1,  fps: 0,  bodyWidth: 12, bodyHeight: 12, behavior: 'static',   description: 'Collectible fruit.' },
  { id: 'banana',      name: 'Banana',      category: 'collectible', path: 'assets/objects/banana.png',      frameWidth: 16, frameHeight: 16, frameCount: 1,  fps: 0,  bodyWidth: 12, bodyHeight: 12, behavior: 'static',   description: 'Collectible fruit.' },
  { id: 'kitkat',      name: 'KitKat',      category: 'collectible', path: 'assets/objects/kitkat.png',      frameWidth: 16, frameHeight: 16, frameCount: 12,  fps: 10,  bodyWidth: 12, bodyHeight: 12, behavior: 'animated',   description: 'Collectible candy bar.' },
  { id: 'poop',        name: 'Poop',        category: 'collectible', path: 'assets/objects/poop.png',        frameWidth: 16, frameHeight: 16, frameCount: 1,   fps: 0,   bodyWidth: 12, bodyHeight: 12, behavior: 'static',     description: 'Collectible poop.' },
  { id: 'cake',        name: 'Cake',        category: 'collectible', path: 'assets/objects/cake.png',        frameWidth: 32, frameHeight: 32, frameCount: 6,   fps: 10,   bodyWidth: 32, bodyHeight: 32, behavior: 'animated',     description: 'Collectible cake.' },
  { id: 'coin_small_gold',   name: 'Small Gold Coin',   category: 'collectible', path: 'assets/objects/coin_small_gold.png',   frameWidth: 16, frameHeight: 16, frameCount: 6,  fps: 10, bodyWidth: 10, bodyHeight: 10, behavior: 'animated', description: 'Smaller gold coin. Quick pickup for points.' },
  { id: 'coin_small_silver', name: 'Small Silver Coin', category: 'collectible', path: 'assets/objects/coin_small_silver.png', frameWidth: 16, frameHeight: 16, frameCount: 6,  fps: 10, bodyWidth: 10, bodyHeight: 10, behavior: 'animated', description: 'Smaller silver coin. Quick pickup for points.' },
  { id: 'boygame_coin', name: 'Boygame Coin', category: 'collectible', path: 'assets/objects/boygame/coin.png', frameWidth: 16, frameHeight: 16, frameCount: 4, fps: 9, animationFrames: [0, 1, 3, 1], bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Smooth spinning Boygame coin. Collect for points.' },
  { id: 'boygame_coin_small', name: 'Boygame Small Coin', category: 'collectible', path: 'assets/objects/boygame/coin_small.png', frameWidth: 16, frameHeight: 16, frameCount: 4, fps: 9, animationFrames: [0, 1, 3, 1], bodyWidth: 10, bodyHeight: 10, behavior: 'animated', description: 'Small smooth-spinning Boygame coin. Collect for points.' },
  { id: 'boygame_heart', name: 'Boygame Heart', category: 'collectible', path: 'assets/objects/boygame/heart.png', frameWidth: 16, frameHeight: 16, frameCount: 9, fps: 9, animationFrames: [0, 1, 4, 5, 6, 7, 6, 5, 4, 1], defaultFrame: 0, bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Smooth spinning Boygame heart collectible.' },

  // ── Hazards ──
  { id: 'spikes',      name: 'Spikes',      category: 'hazard',      path: 'assets/enemies/spikes.png',      frameWidth: 16, frameHeight: 16, frameCount: 4,  fps: 8,  bodyWidth: 14, bodyHeight: 10, behavior: 'animated', description: 'Animated spike trap. Kills on contact.' },
  { id: 'saw',         name: 'Saw',         category: 'hazard',      path: 'assets/enemies/saw.png',         frameWidth: 34, frameHeight: 34, frameCount: 4,  fps: 8,  animationFrames: [0, 2, 3, 2], bodyWidth: 24, bodyHeight: 24, previewWidth: 24, previewHeight: 24, previewOffsetX: 5, previewOffsetY: 5, behavior: 'animated', description: 'Spinning blade. Orbits in a circle.' },
  { id: 'fire',        name: 'Fire',        category: 'hazard',      path: 'assets/enemies/fire.png',        frameWidth: 16, frameHeight: 16, frameCount: 6,  fps: 10, bodyWidth: 12, bodyHeight: 14, behavior: 'animated', lightEmission: FIRE_LIGHT_EMISSION, description: 'Stationary flame. Burns on contact.' },
  { id: 'fireball',    name: 'Fireball',    category: 'hazard',      path: 'assets/enemies/fireball.png',    frameWidth: 16, frameHeight: 16, frameCount: 4,  fps: 10, facingDirection: 'right', bodyWidth: 12, bodyHeight: 12, behavior: 'animated', description: 'Shoots in a direction. Kills on contact.' },
  { id: 'bomb',        name: 'Bomb',        category: 'hazard',      path: 'assets/enemies/bomb.png',        frameWidth: 32, frameHeight: 48, frameCount: 15, fps: 8,  bodyWidth: 18, bodyHeight: 22, bodyOffsetX: 7, bodyOffsetY: 18, behavior: 'animated', description: 'Bomb hazard. Touching it is lethal.' },
  { id: 'wood_stakes', name: 'Wood Stakes', category: 'hazard',      path: 'assets/enemies/wood_stakes.png', frameWidth: 32, frameHeight: 32, frameCount: 1,  fps: 0,  bodyWidth: 28, bodyHeight: 28, behavior: 'static',   description: 'Sharpened stakes. Kills on contact.' },
  { id: 'cannon',      name: 'Cannon',      category: 'hazard',      path: 'assets/enemies/cannon.png',      frameWidth: 32, frameHeight: 32, frameCount: 6,  fps: 10, animationFrames: [0, 0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 0, 0, 0], facingDirection: 'left', bodyWidth: 24, bodyHeight: 18, behavior: 'shooter',  description: 'Shoots bullets in the direction it faces.' },
  { id: 'cactus',      name: 'Cactus',      category: 'hazard',      path: 'assets/enemies/cactus.png',      frameWidth: 32, frameHeight: 32, frameCount: 6,  fps: 8,  facingDirection: 'right', bodyWidth: 16, bodyHeight: 26, behavior: 'animated', description: 'Animated cactus hazard. Hurts on contact.' },
  { id: 'fire_big',    name: 'Big Fire',    category: 'hazard',      path: 'assets/enemies/fire_big.png',    frameWidth: 32, frameHeight: 32, frameCount: 6,  fps: 10, bodyWidth: 18, bodyHeight: 20, behavior: 'animated', lightEmission: FIRE_BIG_LIGHT_EMISSION, description: 'Large flame hazard. Burns on contact.' },
  { id: 'ice_spikes',  name: 'Ice Spikes',  category: 'hazard',      path: 'assets/enemies/ice_spikes.png',  frameWidth: 16, frameHeight: 16, frameCount: 8,  fps: 8,  bodyWidth: 14, bodyHeight: 10, behavior: 'animated', description: 'Frozen spike trap. Kills on contact.' },
  { id: 'icicle',      name: 'Icicle',      category: 'hazard',      path: 'assets/enemies/icicle.png',      frameWidth: 48, frameHeight: 48, frameCount: 6,  fps: 8,  animationFrames: [0, 1, 2, 3], bodyWidth: 14, bodyHeight: 40, bodyOffsetX: 17, bodyOffsetY: 4, behavior: 'animated', description: 'Hanging icicle. Touching it is lethal.' },
  { id: 'lightning',   name: 'Lightning',   category: 'hazard',      path: 'assets/enemies/lightning.png',   frameWidth: 64, frameHeight: 96, frameCount: 4,  fps: 10, animationFrames: [0, 1], defaultFrame: 1, bodyWidth: 18, bodyHeight: 84, bodyOffsetX: 23, bodyOffsetY: 6, behavior: 'animated', description: 'Lightning strike hazard. Periodically flashes and is deadly while active.' },
  { id: 'propeller',   name: 'Propeller',   category: 'hazard',      path: 'assets/enemies/propeller.png',   frameWidth: 16, frameHeight: 16, frameCount: 4,  fps: 12, bodyWidth: 14, bodyHeight: 14, behavior: 'animated', description: 'Spinning blade propeller. Kills on contact.' },
  { id: 'quicksand',   name: 'Quicksand',   category: 'hazard',      path: 'assets/enemies/quicksand.png',   frameWidth: 32, frameHeight: 32, frameCount: 8,  fps: 8,  bodyWidth: 28, bodyHeight: 18, behavior: 'animated', description: 'Viscous sand that drags you down and slows movement.' },
  { id: 'cactus_spike',name: 'Cactus Spike',category: 'hazard',      path: 'assets/enemies/cactus_spike.png',frameWidth: 16, frameHeight: 16, frameCount: 1,  fps: 0,  facingDirection: 'left', bodyWidth: 8,  bodyHeight: 7,  bodyOffsetX: 4, bodyOffsetY: 5, previewWidth: 8, previewHeight: 7, previewOffsetX: 4, previewOffsetY: 5, behavior: 'static',   description: 'Single cactus spike. Kills on contact.' },
  { id: 'lava_surface',name: 'Lava Pool',   category: 'hazard',      path: 'assets/deco/lava_surface.png',   frameWidth: 48, frameHeight: 48, frameCount: 8,  fps: 8,  bodyWidth: 44, bodyHeight: 22, bodyOffsetX: 2, bodyOffsetY: 24, behavior: 'animated', lightEmission: LAVA_OBJECT_LIGHT_EMISSION, description: 'Animated lava surface. There is no swimming, only death.' },
  { id: 'water_surface_a', name: 'Toxic Water Pool', category: 'hazard', path: 'assets/deco/water_surface_a.png', frameWidth: 32, frameHeight: 32, frameCount: 8, fps: 8, bodyWidth: 28, bodyHeight: 16, bodyOffsetX: 2, bodyOffsetY: 16, behavior: 'animated', description: 'Toxic water. Kills on contact.' },
  { id: 'water_surface_b', name: 'Toxic Water Ripple', category: 'hazard', path: 'assets/deco/water_surface_b.png', frameWidth: 16, frameHeight: 16, frameCount: 5, fps: 8, bodyWidth: 14, bodyHeight: 8, bodyOffsetX: 1, bodyOffsetY: 8, behavior: 'animated', description: 'Small toxic water hazard. Kills on contact.' },
  { id: 'swimmable_water_pool', name: 'Water Pool', category: 'interactive', path: 'assets/deco/water_surface_a.png', frameWidth: 32, frameHeight: 32, frameCount: 8, fps: 8, bodyWidth: 32, bodyHeight: 24, bodyOffsetX: 0, bodyOffsetY: 8, behavior: 'animated', swimmable: true, description: 'Swimmable water. Press Jump for a swim stroke. Place on Terrain for swimming.' },
  { id: 'swimmable_water_ripple', name: 'Water Ripple', category: 'interactive', path: 'assets/deco/water_surface_b.png', frameWidth: 16, frameHeight: 16, frameCount: 5, fps: 8, bodyWidth: 16, bodyHeight: 12, bodyOffsetX: 0, bodyOffsetY: 4, behavior: 'animated', swimmable: true, description: 'Small swimmable water. Press Jump for a swim stroke. Place on Terrain for swimming.' },
  { id: 'tornado_sand',name: 'Sand Tornado',category: 'interactive', path: 'assets/enemies/tornado_sand.png',frameWidth: 48, frameHeight: 48, frameCount: 8,  fps: 10, bodyWidth: 28, bodyHeight: 40, behavior: 'animated', description: 'Utility tornado. Launches player in air.' },
  { id: 'tornado',     name: 'Tornado',     category: 'interactive', path: 'assets/enemies/tornado.png',     frameWidth: 48, frameHeight: 48, frameCount: 8,  fps: 10, bodyWidth: 28, bodyHeight: 40, behavior: 'animated', description: 'Utility tornado. Launches player in air.' },

  // ── Enemies ──
  { id: 'slime_blue',  name: 'Blue Slime',  category: 'enemy',       path: 'assets/enemies/slime_blue.png',  frameWidth: 16, frameHeight: 16, frameCount: 5,  fps: 6,  facingDirection: 'left', bodyWidth: 12, bodyHeight: 10, behavior: 'patrol',   description: 'Patrols back and forth. Kills on contact.' },
  { id: 'slime_red',   name: 'Red Slime',   category: 'enemy',       path: 'assets/enemies/slime_red.png',   frameWidth: 16, frameHeight: 16, frameCount: 5,  fps: 6,  facingDirection: 'left', bodyWidth: 12, bodyHeight: 10, behavior: 'patrol',   description: 'Patrols back and forth. Kills on contact.' },
  { id: 'bat',         name: 'Bat',         category: 'enemy',       path: 'assets/enemies/bat.png',         frameWidth: 32, frameHeight: 32, frameCount: 8,  fps: 8,  animationFrames: [4, 5, 6, 7, 6, 5], defaultFrame: 6, facingDirection: 'right', bodyWidth: 24, bodyHeight: 20, behavior: 'fly',      description: 'Flies in a wave pattern; rides slopes like fish. Kills on contact.' },
  { id: GHOST_OBJECT_ID, name: 'Ghost',     category: 'enemy',       path: 'assets/enemies/ghost/idle.png',  frameWidth: 48, frameHeight: 48, frameCount: 8,  fps: 8,  defaultFrame: 0, facingDirection: 'right', bodyWidth: 22, bodyHeight: 20, bodyOffsetX: 11, bodyOffsetY: 13, previewWidth: 24, previewHeight: 22, previewOffsetX: 10, previewOffsetY: 12, placeUsingPreviewBounds: true, collidesWithWorld: false, behavior: 'fly', description: 'Phases through walls while drifting in the air. Kills on contact.' },
  { id: 'crab',        name: 'Crab',        category: 'enemy',       path: 'assets/enemies/crab.png',        frameWidth: 32, frameHeight: 16, frameCount: 9,  fps: 8,  animationFrames: [0, 1, 2, 1], defaultFrame: 1, facingDirection: 'left', bodyWidth: 24, bodyHeight: 10, behavior: 'patrol',   description: 'Patrols back and forth. Kills on contact.' },
  { id: 'bird',        name: 'Bird',        category: 'enemy',       path: 'assets/enemies/bird.png',        frameWidth: 32, frameHeight: 32, frameCount: 4,  fps: 10, facingDirection: 'left', bodyWidth: 24, bodyHeight: 20, behavior: 'fly',      description: 'Flies in a wave pattern; rides slopes like fish. Kills on contact.' },
  { id: 'fish',        name: 'Fish',        category: 'enemy',       path: 'assets/enemies/fish.png',        frameWidth: 32, frameHeight: 16, frameCount: 3,  fps: 8,  animationFrames: [0, 1, 2, 1], defaultFrame: 1, facingDirection: 'right', bodyWidth: 22, bodyHeight: 10, behavior: 'fly',      description: 'Swims left and right; rides slopes by deflecting Y. Kills on contact.' },
  { id: 'frog',        name: 'Frog',        category: 'enemy',       path: 'assets/enemies/frog.png',        frameWidth: 32, frameHeight: 32, frameCount: 4,  fps: 6,  facingDirection: 'right', bodyWidth: 24, bodyHeight: 24, behavior: 'bounce',   description: 'Hops around periodically. Kills on contact.' },
  { id: 'snake',       name: 'Snake',       category: 'enemy',       path: 'assets/enemies/snake.png',       frameWidth: 32, frameHeight: 32, frameCount: 4,  fps: 6,  facingDirection: 'left', bodyWidth: 24, bodyHeight: 20, behavior: 'patrol',   description: 'Patrols back and forth. Kills on contact.' },
  { id: 'penguin',     name: 'Penguin',     category: 'enemy',       path: 'assets/enemies/penguin.png',     frameWidth: 32, frameHeight: 32, frameCount: 4,  fps: 6,  facingDirection: 'right', bodyWidth: 24, bodyHeight: 28, behavior: 'patrol',   description: 'Patrols back and forth. Kills on contact.' },
  { id: 'bear_brown',  name: 'Brown Mouse', category: 'enemy',       path: 'assets/enemies/bear_brown.png',  frameWidth: 32, frameHeight: 32, frameCount: 8,  fps: 6,  animationFrames: [4, 5, 6, 7, 6, 5], defaultFrame: 5, facingDirection: 'right', bodyWidth: 24, bodyHeight: 22, behavior: 'patrol',   description: 'Small patrol mouse. Kills on contact.' },
  { id: 'bear_polar',  name: 'White Mouse', category: 'enemy',       path: 'assets/enemies/bear_polar.png',  frameWidth: 32, frameHeight: 32, frameCount: 8,  fps: 6,  animationFrames: [4, 5, 6, 7, 6, 5], defaultFrame: 5, facingDirection: 'right', bodyWidth: 24, bodyHeight: 22, behavior: 'patrol',   description: 'Small patrol mouse. Kills on contact.' },
  { id: 'chicken',     name: 'Chicken',     category: 'enemy',       path: 'assets/enemies/chicken.png',     frameWidth: 32, frameHeight: 32, frameCount: 14, fps: 8,  animationFrames: [7, 8, 9, 10, 11, 12, 13], defaultFrame: 7, facingDirection: 'left', bodyWidth: 18, bodyHeight: 16, behavior: 'patrol',   description: 'Quick patrol enemy. Kills on contact.' },
  { id: 'shark',       name: 'Shark',       category: 'enemy',       path: 'assets/enemies/shark.png',       frameWidth: 64, frameHeight: 32, frameCount: 4,  fps: 8,  animationFrames: [0, 1, 2, 3, 2, 1], defaultFrame: 1, facingDirection: 'left', bodyWidth: 48, bodyHeight: 18, behavior: 'fly',      description: 'Cruises left and right; rides slopes by deflecting Y. Kills on contact.' },
  { id: SWORDSMAN_AI_OBJECT_ID, name: 'Sword Hunter', category: 'enemy', path: 'assets/enemies/swordsman_ai/sword_idle.png', frameWidth: 48, frameHeight: 48, frameCount: 10, fps: 8, defaultFrame: 0, facingDirection: 'right', bodyWidth: 10, bodyHeight: 26, bodyOffsetX: 19, bodyOffsetY: 14, displayScale: 1.12, displayOffsetY: 8, previewWidth: 18, previewHeight: 28, previewOffsetX: 15, previewOffsetY: 20, placeUsingPreviewBounds: true, behavior: 'patrol', description: 'Smart sword enemy. Patrols, chases nearby players, and attacks with a timed slash. Cannot fit 1-tile tunnels.' },
  { id: POLICE_PATROLMAN_OBJECT_ID, name: 'Police Patrolman', category: 'enemy', path: 'assets/enemies/police_patrolman/idle.png', frameWidth: 64, frameHeight: 64, frameCount: 6, fps: 6, defaultFrame: 0, facingDirection: 'right', bodyWidth: 10, bodyHeight: 27, bodyOffsetX: 29, bodyOffsetY: 37, displayScale: 1.25, displayOffsetY: -8, previewWidth: 22, previewHeight: 34, previewOffsetX: 22, previewOffsetY: 30, placeUsingPreviewBounds: true, behavior: 'patrol', description: 'Ranged police enemy. Can hunt players across platforms or patrol with optional shooting.' },
  { id: POLICEWOMAN_OBJECT_ID, name: 'Policewoman', category: 'enemy', path: 'assets/enemies/policewoman/idle.png', frameWidth: 64, frameHeight: 64, frameCount: 6, fps: 6, defaultFrame: 0, facingDirection: 'right', bodyWidth: 10, bodyHeight: 27, bodyOffsetX: 25, bodyOffsetY: 37, displayScale: 1.25, displayOffsetY: -8, previewWidth: 20, previewHeight: 34, previewOffsetX: 20, previewOffsetY: 30, placeUsingPreviewBounds: true, behavior: 'patrol', description: 'Ranged police enemy. Can hunt players across platforms or patrol with optional shooting.' },

  // ── NPCs ──
  { id: JIMOTHY_OBJECT_ID, name: 'Jimothy', category: 'npc', path: 'assets/npc/jimothy.png', frameWidth: 32, frameHeight: 32, frameCount: 12, fps: 4, animationFrames: [0, 1], defaultFrame: 0, facingDirection: 'right', bodyWidth: 24, bodyHeight: 16, bodyOffsetX: 4, bodyOffsetY: 16, behavior: 'static', description: 'A friendly NPC who can idle, wander, patrol, follow players, and deliver dialogue.' },

  // ── Interactive ──
  { id: 'bounce_pad',  name: 'Bounce Pad',  category: 'interactive', path: 'assets/objects/bounce_pad.png',  frameWidth: 16, frameHeight: 32, frameCount: 4,  fps: 0,  bodyWidth: 16, bodyHeight: 8,  behavior: 'bounce',   description: 'Launches player upward on contact.' },
  { id: 'spring_side', name: 'Sideways Spring', category: 'interactive', path: 'assets/objects/spring-side-v1.png', frameWidth: 16, frameHeight: 16, frameCount: 2, fps: 0, facingDirection: 'right', bodyWidth: 14, bodyHeight: 14, bodyOffsetX: 1, bodyOffsetY: 1, behavior: 'bounce', description: 'Bounces you sideways. Choose Left or Right in the object controls.' },
  { id: 'spring_diagonal', name: 'Diagonal Spring', category: 'interactive', path: 'assets/objects/spring-diagonal-v1.png', frameWidth: 24, frameHeight: 24, frameCount: 2, fps: 0, facingDirection: 'right', bodyWidth: 18, bodyHeight: 18, bodyOffsetX: 3, bodyOffsetY: 3, behavior: 'bounce', description: 'Bounces you up and sideways. Choose Left or Right in the object controls.' },
  { id: 'double_jump_feather', name: 'Jump Feather', category: 'interactive', path: 'assets/objects/jump-feather-v1.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 14, bodyHeight: 14, bodyOffsetX: 1, bodyOffsetY: 1, behavior: 'static', description: 'Touch to gain one extra midair Jump. Returns after three seconds. Extra jumps do not stack.' },
  { id: 'spawn_point', name: 'Spawn Point', category: 'interactive', path: 'assets/objects/sign_arrow.png',  frameWidth: 16, frameHeight: 32, frameCount: 1,  fps: 0,  bodyWidth: 0,  bodyHeight: 0,  behavior: 'static',   description: 'Player spawn marker. Only one is stored per room.' },
  { id: 'checkpoint_flag', name: 'Checkpoint', category: 'interactive', path: 'assets/objects/flag.png', frameWidth: 32, frameHeight: 32, frameCount: 9, fps: 8, bodyWidth: 12, bodyHeight: 28, bodyOffsetX: 10, bodyOffsetY: 4, behavior: 'animated', description: 'Touch to respawn here after a death. Resets when you restart the level.' },
  { id: 'flag',        name: 'Flag',        category: 'interactive', path: 'assets/objects/flag.png',        frameWidth: 32, frameHeight: 32, frameCount: 9,  fps: 8,  bodyWidth: 8,  bodyHeight: 28, behavior: 'animated', description: 'Goal marker. Reach to complete the room.' },
  { id: 'door_locked', name: 'Locked Door', category: 'interactive', path: 'assets/objects/door_locked.png', frameWidth: 32, frameHeight: 48, frameCount: 1,  fps: 0,  facingDirection: 'right', bodyWidth: 32, bodyHeight: 48, bodyOffsetX: 2, bodyOffsetY: 4, behavior: 'static',   description: 'A key-gated door. Collect a key to unlock and pass through.' },
  { id: 'door_metal',  name: 'Metal Door',  category: 'platform',    path: 'assets/objects/metal_door_locked.png', frameWidth: 32, frameHeight: 48, frameCount: 1,  fps: 0,  facingDirection: 'right', bodyWidth: 32, bodyHeight: 48, bodyOffsetX: 2, bodyOffsetY: 4, behavior: 'static',   description: 'Pressure-plate door. Opens while its linked plate stays pressed.' },
  { id: 'door_locked_narrow', name: 'Narrow Wooden Door', category: 'interactive', path: 'assets/objects/door_locked_narrow.png', frameWidth: 16, frameHeight: 48, frameCount: 1,  fps: 0,  facingDirection: 'right', bodyWidth: 12, bodyHeight: 44, bodyOffsetX: 2, bodyOffsetY: 4, behavior: 'static',   description: 'Key-gated narrow wooden door. Collect a key to unlock and pass through, or link it to a pressure plate.' },
  { id: 'door_metal_narrow',  name: 'Narrow Metal Door',  category: 'platform',    path: 'assets/objects/metal_door_locked_narrow.png', frameWidth: 16, frameHeight: 48, frameCount: 1,  fps: 0,  facingDirection: 'right', bodyWidth: 12, bodyHeight: 44, bodyOffsetX: 2, bodyOffsetY: 4, behavior: 'static',   description: 'Pressure-plate narrow metal door. Opens while its linked plate stays pressed.' },
  { id: 'trapdoor_locked', name: 'Locked Trapdoor', category: 'interactive', path: 'assets/objects/trapdoor.png', frameWidth: 16, frameHeight: 16, frameCount: 1,  fps: 0,  facingDirection: 'right', bodyWidth: 16, bodyHeight: 16, bodyOffsetX: 0, bodyOffsetY: 0, behavior: 'static',   description: 'A linked trapdoor. Open it with a pressure plate.' },
  { id: 'trapdoor_metal',  name: 'Metal Trapoor',  category: 'platform',    path: 'assets/objects/trapdoor2.png', frameWidth: 16, frameHeight: 16, frameCount: 1,  fps: 0,  facingDirection: 'right', bodyWidth: 16, bodyHeight: 16, bodyOffsetX: 0, bodyOffsetY: 0, behavior: 'static',   description: 'Pressure-plate trapdoor. Opens while its linked plate stays pressed.' },
  { id: 'blast_door',  name: 'Blast Door',  category: 'platform',    path: 'assets/objects/blast_door.png', frameWidth: 16, frameHeight: 16, frameCount: 1,  fps: 0,  facingDirection: 'right', bodyWidth: 16, bodyHeight: 16, bodyOffsetX: 0, bodyOffsetY: 0, behavior: 'static',   description: 'Pressure-plate closing door. Closes while its linked plate stays pressed.' },
  { id: 'barricade',  name: 'Barricade',  category: 'platform',    path: 'assets/objects/barricade.png', frameWidth: 16, frameHeight: 16, frameCount: 1,  fps: 0,  facingDirection: 'right', bodyWidth: 16, bodyHeight: 16, bodyOffsetX: 0, bodyOffsetY: 0, behavior: 'static',   description: 'Pressure-plate building barricade. Pressure plate activates the build to permanently block paths.' },
  { id: 'wooden_bridge',  name: 'Wooden Bridge',  category: 'platform',    path: 'assets/objects/wooden_bridge.png', frameWidth: 64, frameHeight: 16, frameCount: 1,  fps: 0,  facingDirection: 'right', bodyWidth: 64, bodyHeight: 16, bodyOffsetX: 0, bodyOffsetY: 0, behavior: 'static',   description: 'Pressure-plate building bridge. Pressure plate activates the build to permanently create a bridge.' },
  { id: 'crate',       name: 'Crate',       category: 'platform',    path: 'assets/objects/crate.png', frameWidth: 32, frameHeight: 32, frameCount: 4,  fps: 0,  defaultFrame: 0, bodyWidth: 16, bodyHeight: 16, bodyOffsetX: 8, bodyOffsetY: 10, displayOffsetX: -8, displayOffsetY: 6, previewWidth: 16, previewHeight: 16, previewOffsetX: 8, previewOffsetY: 10, behavior: 'static',   interaction: 'pushable', description: 'Solid block. Stand on it, push it, or break it with a butt stomp.' },
  { id: ROLLING_BALL_OBJECT_ID, name: 'Rolling Ball', category: 'platform', path: 'assets/objects/rolling-ball.png', frameWidth: ROLLING_BALL_FRAME_SIZE, frameHeight: ROLLING_BALL_FRAME_SIZE, frameCount: ROLLING_BALL_COLUMNS * ROLLING_BALL_ROWS, fps: 0, defaultFrame: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', description: 'A round ball. Weight, hurt flags, and whether it can be pushed come from the selected graphic.' },
  { id: TRIANGLE_PIECE_OBJECT_ID, name: 'Triangle', category: 'platform', path: 'assets/objects/triangle-piece.png', frameWidth: 32, frameHeight: 32, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', description: 'Right-triangle ramp. Balls roll down it, and actors walk slopes up to 45 degrees.' },
  { id: 'brick_box',   name: 'Brick Box',   category: 'platform',    path: 'assets/objects/brick_box.png',   frameWidth: 32, frameHeight: 32, frameCount: 6,  fps: 0,  defaultFrame: 5, bodyWidth: 16, bodyHeight: 16, bodyOffsetX: 8, bodyOffsetY: 8, previewWidth: 16, previewHeight: 16, previewOffsetX: 8, previewOffsetY: 8, placeUsingPreviewBounds: true, behavior: 'static',   description: 'Solid brick block. Stand on it, break it from below, or break it with a butt stomp.' },
  { id: MOVING_PLATFORM_OBJECT_ID, name: 'Moving Platform', category: 'platform', path: 'assets/objects/moving_platform.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, facingDirection: 'right', bodyWidth: 16, bodyHeight: 8, bodyOffsetX: 0, bodyOffsetY: 4, behavior: 'static', collidesWithWorld: false, description: 'Linked platform. Connect it to a Moving Platform Anchor to make it patrol.' },
  { id: MOVING_PLATFORM_ENDPOINT_OBJECT_ID, name: 'Moving Platform Anchor', category: 'interactive', path: 'assets/objects/platform_anchor.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', description: 'Editor marker for linked moving platforms.' },
  { id: PORTAL_A_OBJECT_ID, name: 'Portal A', category: 'interactive', path: 'assets/tilesets/special.png?v=2026-06-09-portal-objects', frameWidth: 16, frameHeight: 16, frameCount: 18, fps: 0, defaultFrame: 16, bodyWidth: 16, bodyHeight: 16, behavior: 'static', collidesWithWorld: false, description: 'Teleport portal. Link it to a Portal B object.' },
  { id: PORTAL_B_OBJECT_ID, name: 'Portal B', category: 'interactive', path: 'assets/tilesets/special.png?v=2026-06-09-portal-objects', frameWidth: 16, frameHeight: 16, frameCount: 18, fps: 0, defaultFrame: 17, bodyWidth: 16, bodyHeight: 16, behavior: 'static', collidesWithWorld: false, description: 'Teleport portal. Link it to a Portal A object.' },
  { id: PORTAL_GUN_OBJECT_ID, name: 'Portal Gun', category: 'interactive', path: 'assets/objects/portal-gun-v1.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, defaultFrame: 0, bodyWidth: 14, bodyHeight: 14, bodyOffsetX: 1, bodyOffsetY: 1, behavior: 'static', collidesWithWorld: false, description: 'Equips a Portal Gun for this room. Shoot glowing Portal Walls.' },
  { id: FLUID_SENSOR_OBJECT_ID, name: 'Fluid Sensor', category: 'interactive', path: 'assets/objects/fluid-sensor-v1.png', frameWidth: 16, frameHeight: 16, frameCount: 2, fps: 0, defaultFrame: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', description: 'Triggers a linked door, bridge, or cage when submerged in fluid.' },
  { id: PHASE_FIZZLER_OBJECT_ID, name: 'Phase Fizzler', category: 'interactive', path: 'assets/objects/phase-fizzler-v1.png', frameWidth: 16, frameHeight: 48, frameCount: 2, fps: 6, defaultFrame: 0, bodyWidth: 10, bodyHeight: 48, bodyOffsetX: 3, bodyOffsetY: 0, behavior: 'animated', collidesWithWorld: false, description: 'Clears active portals on contact and blocks portal shots and fluids.' },
  { id: BLOCK_SWITCH_OBJECT_ID, name: 'Block Switch', category: 'platform', path: 'assets/objects/switch-block-blue-active.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 16, bodyHeight: 16, behavior: 'static', description: 'Hit this active-color block from below, or bump it with certain enemies/projectiles, to swap red and blue switch blocks in this room.' },
  { id: SWITCH_BLOCK_ON_OBJECT_ID, name: 'Blue Switch Block', category: 'platform', path: 'assets/objects/switch-block-blue.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 16, bodyHeight: 16, behavior: 'static', description: 'Blue platform block. Starts solid, then toggles with a Block Switch.' },
  { id: SWITCH_BLOCK_OFF_OBJECT_ID, name: 'Red Switch Block', category: 'platform', path: 'assets/objects/switch-block-red.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 16, bodyHeight: 16, behavior: 'static', description: 'Red platform block. Starts inactive, then toggles with a Block Switch.' },
  { id: 'treasure_chest', name: 'Treasure Chest', category: 'platform', path: 'assets/objects/treasure_chest.png', frameWidth: 32, frameHeight: 32, frameCount: 4, fps: 0, defaultFrame: 0, bodyWidth: 28, bodyHeight: 18, bodyOffsetX: 2, bodyOffsetY: 14, behavior: 'static', description: 'Solid chest prop. Good for treasure rooms.' },
  { id: 'log_wall',    name: 'Log Wall',    category: 'platform',    path: 'assets/deco/log_wall.png',       frameWidth: 32, frameHeight: 48, frameCount: 1,  fps: 0,  bodyWidth: 28, bodyHeight: 44, bodyOffsetX: 2, bodyOffsetY: 4, behavior: 'static',   description: 'Tall wooden wall segment. Solid collision.' },
  { id: 'cage',        name: 'Cage',        category: 'platform',    path: 'assets/objects/cage.png',        frameWidth: 18, frameHeight: 32, frameCount: 5,  fps: 0,  defaultFrame: 0, facingDirection: 'right', bodyWidth: 16, bodyHeight: 16, bodyOffsetX: 1, bodyOffsetY: 16, behavior: 'static', description: 'Tall cage prop. Solid collision.' },
  { id: 'sign',        name: 'Sign',        category: 'decoration',  path: 'assets/objects/sign.png',        frameWidth: 16, frameHeight: 32, frameCount: 1,  fps: 0,  facingDirection: 'right', bodyWidth: 0,  bodyHeight: 0,  behavior: 'static',   decorationPaletteGroup: 'props', description: 'Decorative signpost. No collision.' },
  { id: 'sign_arrow',  name: 'Arrow Sign',  category: 'decoration',  path: 'assets/objects/sign_arrow.png',  frameWidth: 16, frameHeight: 32, frameCount: 1,  fps: 0,  facingDirection: 'right', bodyWidth: 0,  bodyHeight: 0,  behavior: 'static',   decorationPaletteGroup: 'props', description: 'Decorative arrow sign. No collision.' },
  { id: 'ladder',      name: 'Ladder',      category: 'interactive', path: 'assets/objects/ladder.png',      frameWidth: 16, frameHeight: 64, frameCount: 1,  fps: 0,  bodyWidth: 16, bodyHeight: 51, bodyOffsetX: 0, bodyOffsetY: 13, previewWidth: 16, previewHeight: 51, previewOffsetX: 0, previewOffsetY: 13, behavior: 'static', climbable: true, description: 'Climbable surface. Press up to climb.' },
  ...JUNGLE_CLIMBING_VINE_OBJECTS,
  { id: 'floor_trigger', name: 'Pressure Plate', category: 'interactive', path: 'assets/objects/floor_trigger.png', frameWidth: 16, frameHeight: 16, frameCount: 2, fps: 0, defaultFrame: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', description: 'Link this plate to a door, cage, or chest, then press it with a player, monster, or crate.' },
  { id: 'button',      name: 'Button',      category: 'decoration',  path: 'assets/objects/button.png',      frameWidth: 16, frameHeight: 16, frameCount: 4,  fps: 0,  defaultFrame: 0, bodyWidth: 0,  bodyHeight: 0,  behavior: 'static',   decorationPaletteGroup: 'props', description: 'Floor button prop. No collision.' },

  // ── Decorations ──
  { id: 'boygame_chest', name: 'Boygame Chest', category: 'decoration', path: 'assets/objects/boygame/chest.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'props', description: 'Closed Boygame treasure chest decoration.' },
  { id: 'boygame_chest_open', name: 'Boygame Open Chest', category: 'decoration', path: 'assets/objects/boygame/chest_open.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'props', description: 'Open Boygame treasure chest decoration.' },
  { id: 'boygame_sign_left', name: 'Boygame Left Sign', category: 'decoration', path: 'assets/objects/boygame/sign_arrow_left.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'props', description: 'Boygame arrow sign pointing left.' },
  { id: 'boygame_sign_right', name: 'Boygame Right Sign', category: 'decoration', path: 'assets/objects/boygame/sign_arrow_right.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'props', description: 'Boygame arrow sign pointing right.' },
  { id: 'boygame_boot', name: 'Boygame Boot', category: 'decoration', path: 'assets/objects/boygame/boot.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'props', description: 'Small Boygame boot decoration.' },
  { id: 'boygame_tree', name: 'Boygame Tree', category: 'decoration', path: 'assets/objects/boygame/tree.png', frameWidth: 32, frameHeight: 32, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'trees', decorationPaletteSubgroup: 'classic', treePaletteFamily: 'classic', description: 'Large Boygame tree decoration.' },
  { id: 'boygame_rocks', name: 'Boygame Rocks', category: 'decoration', path: 'assets/objects/boygame/rocks.png', frameWidth: 32, frameHeight: 32, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'rocks', description: 'Large Boygame rock pile decoration.' },
  { id: 'boygame_rock_shard', name: 'Boygame Rock Shard', category: 'decoration', path: 'assets/objects/boygame/rock_shard.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'rocks', description: 'Small Boygame rock shard decoration.' },
  { id: 'boygame_flower', name: 'Boygame Flower', category: 'decoration', path: 'assets/objects/boygame/flower.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'plants', description: 'Small Boygame flower decoration.' },
  { id: 'boygame_grass', name: 'Boygame Grass', category: 'decoration', path: 'assets/objects/boygame/grass.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'plants', description: 'Boygame grass clump decoration.' },
  { id: 'boygame_pebbles', name: 'Boygame Pebbles', category: 'decoration', path: 'assets/objects/boygame/pebbles.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'rocks', description: 'Boygame ground pebbles decoration.' },
  { id: 'boygame_rune_stone', name: 'Boygame Rune Stone', category: 'decoration', path: 'assets/objects/boygame/rune_stone.png', frameWidth: 16, frameHeight: 16, frameCount: 1, fps: 0, bodyWidth: 0, bodyHeight: 0, behavior: 'static', decorationPaletteGroup: 'rocks', description: 'Carved Boygame rune stone decoration.' },
  { id: 'boygame_wall_torch', name: 'Boygame Wall Torch', category: 'decoration', path: 'assets/objects/boygame/wall_torch.png', frameWidth: 16, frameHeight: 16, frameCount: 4, fps: 9, bodyWidth: 0, bodyHeight: 0, behavior: 'animated', lightEmission: BOYGAME_TORCH_LIGHT_EMISSION, decorationPaletteGroup: 'props', description: 'Animated Boygame wall torch with a flickering light in dark rooms.' },
  ...JUNGLE_VINE_DECORATION_OBJECTS,
  ...DEVKIDD_TREE_DECORATION_OBJECTS,
  { id: 'bush',        name: 'Bush',        category: 'decoration',  path: 'assets/deco/bush.png',           frameWidth: 32, frameHeight: 16, frameCount: 1,  fps: 0,  bodyWidth: 0,  bodyHeight: 0,  behavior: 'static',   decorationPaletteGroup: 'plants', description: 'Decorative bush. No collision.' },
  { id: 'rock',        name: 'Rock',        category: 'decoration',  path: 'assets/deco/rock.png',           frameWidth: 16, frameHeight: 16, frameCount: 1,  fps: 0,  bodyWidth: 0,  bodyHeight: 0,  behavior: 'static',   decorationPaletteGroup: 'rocks', description: 'Decorative rock. No collision.' },
  { id: 'tree',        name: 'Tree',        category: 'decoration',  path: 'assets/deco/tree.png',           frameWidth: 48, frameHeight: 48, frameCount: 1,  fps: 0,  bodyWidth: 0,  bodyHeight: 0,  behavior: 'static',   decorationPaletteGroup: 'trees', decorationPaletteSubgroup: 'classic', treePaletteFamily: 'classic', description: 'Decorative tree. No collision.' },
  { id: 'tree_b',      name: 'Tree B',      category: 'decoration',  path: 'assets/deco/tree_b.png',         frameWidth: 48, frameHeight: 64, frameCount: 1,  fps: 0,  bodyWidth: 0,  bodyHeight: 0,  behavior: 'static',   decorationPaletteGroup: 'trees', decorationPaletteSubgroup: 'classic', treePaletteFamily: 'classic', description: 'Large decorative tree. No collision.' },
  { id: 'tree_c',      name: 'Tree C',      category: 'decoration',  path: 'assets/deco/tree_c.png',         frameWidth: 48, frameHeight: 48, frameCount: 1,  fps: 0,  bodyWidth: 0,  bodyHeight: 0,  behavior: 'static',   decorationPaletteGroup: 'trees', decorationPaletteSubgroup: 'classic', treePaletteFamily: 'classic', description: 'Extra palm-like tree decoration.' },
  { id: 'tree_trunk',  name: 'Tree Trunk',  category: 'decoration',  path: 'assets/deco/tree_trunk.png',     frameWidth: 16, frameHeight: 16, frameCount: 1,  fps: 0,  bodyWidth: 0,  bodyHeight: 0,  behavior: 'static',   decorationPaletteGroup: 'trees', decorationPaletteSubgroup: 'classic', treePaletteFamily: 'classic', description: 'Cut stump or trunk decoration.' },
  { id: 'sun',         name: 'Sun',         category: 'decoration',  path: 'assets/deco/sun.png',            frameWidth: 32, frameHeight: 32, frameCount: 6,  fps: 4,  bodyWidth: 0,  bodyHeight: 0,  behavior: 'animated', decorationPaletteGroup: 'sky', description: 'Animated sun. Purely decorative.' },
  { id: 'clouds_deco', name: 'Clouds',      category: 'decoration',  path: 'assets/deco/clouds.png',         frameWidth: 48, frameHeight: 14, frameCount: 1,  fps: 0,  bodyWidth: 0,  bodyHeight: 0,  behavior: 'static',   decorationPaletteGroup: 'sky', description: 'Cloud decoration. No collision.' },
];

export function getObjectById(id: string): GameObjectConfig | undefined {
  return GAME_OBJECTS.find(obj => obj.id === id);
}

export function isPushableObjectConfig(
  config: Pick<GameObjectConfig, 'interaction'> | null | undefined,
): boolean {
  return config?.interaction === 'pushable';
}

export function isClimbableObjectConfig(
  config: Pick<GameObjectConfig, 'climbable'> | null | undefined,
): boolean {
  return config?.climbable === true;
}

export function isDynamicRuntimeObjectConfig(
  config: Pick<GameObjectConfig, 'id' | 'interaction' | 'behavior'> | null | undefined,
): boolean {
  if (!config) {
    return false;
  }

  return (
    isPushableObjectConfig(config)
    || config.behavior === 'fly'
    || config.id === 'cannon_bullet'
    || config.id === 'fireball'
    || config.id === 'crab'
    || config.id === 'slime_blue'
    || config.id === 'slime_red'
    || config.id === 'snake'
    || config.id === 'penguin'
    || config.id === 'frog'
    || config.id === 'bear_brown'
    || config.id === 'bear_polar'
    || config.id === 'chicken'
    || config.id === 'cage'
    || config.id === SWORDSMAN_AI_OBJECT_ID
    || isPoliceEnemyObjectId(config.id)
    || isNpcObjectId(config.id)
    || config.id === MOVING_PLATFORM_OBJECT_ID
  );
}

export function isSolidRuntimeObjectConfig(
  config: Pick<GameObjectConfig, 'category' | 'id' | 'interaction'> | null | undefined,
): boolean {
  if (!config) {
    return false;
  }

  return (
    config.category === 'platform'
    || config.category === 'npc'
    || config.id === 'door_locked'
    || config.id === 'door_locked_narrow'
    || config.id === 'trapdoor_locked'
    || isPushableObjectConfig(config)
  );
}

export function objectCollidesWithWorld(
  config: Pick<GameObjectConfig, 'collidesWithWorld'> | null | undefined,
): boolean {
  return config?.collidesWithWorld !== false;
}

export function isSolidCustomSpriteObjectConfig(
  config: Pick<GameObjectConfig, 'id' | 'category' | 'interaction' | 'customSpriteKind'> | null | undefined,
): boolean {
  if (!config || !isCustomSpriteObjectId(config.id)) {
    return false;
  }

  return (
    config.customSpriteKind === 'solid' ||
    (
      config.customSpriteKind == null &&
      config.category === 'platform' &&
      !isPushableObjectConfig(config)
    )
  );
}

export function placedObjectLayerAllowsRuntimeCollision(
  config: Pick<GameObjectConfig, 'id' | 'category' | 'interaction' | 'customSpriteKind'> | null | undefined,
  placed: Pick<PlacedObject, 'layer'> | null | undefined,
): boolean {
  return (
    (!isSolidCustomSpriteObjectConfig(config) && !isNpcObjectId(config?.id ?? ''))
    || getPlacedObjectLayer(placed) === 'terrain'
  );
}

export function getObjectAnimationFrames(config: GameObjectConfig): number[] {
  if (config.animationFrames && config.animationFrames.length > 0) {
    return [...config.animationFrames];
  }

  return Array.from({ length: config.frameCount }, (_, index) => index);
}

export function getObjectDefaultFrame(config: GameObjectConfig): number {
  if (typeof config.defaultFrame === 'number') {
    return config.defaultFrame;
  }

  return getObjectAnimationFrames(config)[0] ?? 0;
}

export function getObjectPreviewBounds(config: GameObjectConfig): {
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
} {
  return {
    width: config.previewWidth ?? config.frameWidth,
    height: config.previewHeight ?? config.frameHeight,
    offsetX: config.previewOffsetX ?? 0,
    offsetY: config.previewOffsetY ?? 0,
  };
}

export function getObjectDisplayScale(config: GameObjectConfig): number {
  const scale = config.displayScale ?? 1;
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

export function getObjectDisplayOffset(config: GameObjectConfig): { x: number; y: number } {
  return {
    x: config.displayOffsetX ?? 0,
    y: config.displayOffsetY ?? 0,
  };
}

export function getObjectRuntimeBodyOffset(config: GameObjectConfig): [number, number] {
  if (typeof config.bodyOffsetX === 'number' || typeof config.bodyOffsetY === 'number') {
    return [config.bodyOffsetX ?? 0, config.bodyOffsetY ?? 0];
  }

  const centeredX = Math.max(0, (config.frameWidth - config.bodyWidth) * 0.5);
  let offsetY = Math.max(0, (config.frameHeight - config.bodyHeight) * 0.5);

  switch (config.id) {
    case 'bounce_pad':
    case 'crab':
    case 'slime_blue':
    case 'slime_red':
    case 'snake':
    case 'penguin':
    case 'frog':
    case 'spikes':
    case 'ice_spikes':
    case 'cannon':
    case 'cactus':
    case 'tornado':
    case 'tornado_sand':
    case 'fire_big':
    case 'quicksand':
    case 'cactus_spike':
    case 'lava_surface':
    case 'water_surface_a':
    case 'water_surface_b':
    case 'brick_box':
    case 'treasure_chest':
    case 'door_locked':
    case 'door_locked_narrow':
    case 'trapdoor_locked':
    case 'log_wall':
    case 'bear_brown':
    case 'bear_polar':
    case 'chicken':
    case SWORDSMAN_AI_OBJECT_ID:
    case POLICE_PATROLMAN_OBJECT_ID:
    case POLICEWOMAN_OBJECT_ID:
      offsetY = Math.max(0, config.frameHeight - config.bodyHeight);
      break;
    default:
      break;
  }

  return [centeredX, offsetY];
}

export function getObjectRuntimeBodyRect(
  config: GameObjectConfig,
  placementPoint: { x: number; y: number },
): { x: number; y: number; width: number; height: number } {
  const displayScale = getObjectDisplayScale(config);
  const displayOffset = getObjectDisplayOffset(config);
  const bodyWidth = config.bodyWidth > 0 ? config.bodyWidth : config.frameWidth;
  const bodyHeight = config.bodyHeight > 0 ? config.bodyHeight : config.frameHeight;
  const [bodyOffsetX, bodyOffsetY] =
    config.bodyWidth > 0 && config.bodyHeight > 0
      ? getObjectRuntimeBodyOffset(config)
      : [0, 0];

  return {
    x:
      placementPoint.x +
      displayOffset.x -
      config.frameWidth * displayScale * 0.5 +
      bodyOffsetX * displayScale,
    y:
      placementPoint.y +
      displayOffset.y -
      config.frameHeight * displayScale * 0.5 +
      bodyOffsetY * displayScale,
    width: bodyWidth * displayScale,
    height: bodyHeight * displayScale,
  };
}

export function getObjectPlacementPointForTile(
  config: GameObjectConfig,
  tileX: number,
  tileY: number,
): { x: number; y: number } {
  if (!config.placeUsingPreviewBounds) {
    return {
      x: tileX * TILE_SIZE + config.frameWidth / 2,
      y: tileY * TILE_SIZE + TILE_SIZE - config.frameHeight / 2,
    };
  }

  const preview = getObjectPreviewBounds(config);
  const previewLeft = tileX * TILE_SIZE + Math.max(0, (TILE_SIZE - preview.width) / 2);
  const previewTop = tileY * TILE_SIZE + TILE_SIZE - preview.height;

  return {
    x: previewLeft + config.frameWidth / 2 - preview.offsetX,
    y: previewTop + config.frameHeight / 2 - preview.offsetY,
  };
}

export function getObjectPreviewRectForTile(
  config: GameObjectConfig,
  tileX: number,
  tileY: number,
): { x: number; y: number; width: number; height: number } {
  const preview = getObjectPreviewBounds(config);
  const displayScale = getObjectDisplayScale(config);
  const displayOffset = getObjectDisplayOffset(config);
  const placementPoint = getObjectPlacementPointForTile(config, tileX, tileY);

  return {
    x:
      placementPoint.x +
      displayOffset.x -
      config.frameWidth * displayScale * 0.5 +
      preview.offsetX * displayScale,
    y:
      placementPoint.y +
      displayOffset.y -
      config.frameHeight * displayScale * 0.5 +
      preview.offsetY * displayScale,
    width: preview.width * displayScale,
    height: preview.height * displayScale,
  };
}

export function getObjectFrameSourceRect(
  config: GameObjectConfig,
  frame: number,
  sheetWidth: number,
): { sx: number; sy: number; sw: number; sh: number } {
  const columns = Math.max(1, Math.floor(sheetWidth / config.frameWidth));
  const normalizedFrame = Math.max(0, frame);
  const column = normalizedFrame % columns;
  const row = Math.floor(normalizedFrame / columns);
  return {
    sx: column * config.frameWidth,
    sy: row * config.frameHeight,
    sw: config.frameWidth,
    sh: config.frameHeight,
  };
}

export type RhythmBeatDivision = 1 | 2 | 4;
export type MusicalNoteInstrument = 'square' | 'triangle' | 'saw';
export const BOUNCE_PAD_OBJECT_ID = 'bounce_pad' as const;
const NOTE_SCALE_DEGREE_MAX = 14;

// ── Placed Object Instance ──
export interface PlacedObject {
  id: string;        // GameObjectConfig.id
  x: number;         // world pixel x
  y: number;         // world pixel y
  instanceId: string;
  customSpriteKind?: CustomSpriteKind | null;
  facing?: 'left' | 'right';
  layer?: LayerName;
  triggerTargetInstanceId?: string | null;
  coopPlate?: boolean | null;
  linkedTargetInstanceIds?: string[] | null;
  containedObjectId?: string | null;
  signText?: string | null;
  swordsmanObjectiveMode?: SwordsmanObjectiveMode | null;
  swordsmanDefeatMode?: SwordsmanDefeatMode | null;
  bossHitPoints?: number | null;
  policeBehaviorMode?: PoliceBehaviorMode | null;
  policePatrolShoots?: boolean | null;
  npcMode?: NpcMode | null;
  npcPushable?: boolean | null;
  npcCanJumpFall?: boolean | null;
  npcPlayerCollision?: boolean | null;
  npcFriendlyFire?: boolean | null;
  npcName?: string | null;
  npcDefeatMode?: SwordsmanDefeatMode | null;
  ballGraphic?: string | null;
  ballWeight?: number | null;
  ballHurtEnemies?: boolean | null;
  ballHurtFriendlies?: boolean | null;
  ballHurtPlayer?: boolean | null;
  ballPushable?: boolean | null;
  triangleLegX?: number | null;
  triangleLegY?: number | null;
  triangleFill?: string | null;
  triangleStroke?: string | null;
  triangleTileFill?: boolean | null;
  triangleTileMode?: 'wrap' | 'pattern' | 'shuffle' | null;
  triangleTileSlopeOnly?: boolean | null;
  triangleStrokeOn?: boolean | null;
  triangleBackgroundOn?: boolean | null;
  triangleTileFlipX?: 'off' | 'on' | 'rand' | null;
  triangleTileFlipY?: 'off' | 'on' | 'rand' | null;
  triangleTileGids?: number[] | null;
  rhythmBeatDivision?: RhythmBeatDivision | null;
  noteScaleDegree?: number | null;
  noteInstrument?: MusicalNoteInstrument | null;
}

export function normalizeRhythmBeatDivision(value: unknown): RhythmBeatDivision | null {
  return value === 1 || value === 2 || value === 4 ? value : null;
}

export function normalizeNoteScaleDegree(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= NOTE_SCALE_DEGREE_MAX
    ? value
    : null;
}

export function normalizeNoteInstrument(value: unknown): MusicalNoteInstrument | null {
  return value === 'square' || value === 'triangle' || value === 'saw' ? value : null;
}

export function getPlacedRhythmBeatDivision(
  placed: Pick<PlacedObject, 'id' | 'rhythmBeatDivision'> | null | undefined,
): RhythmBeatDivision | null {
  return placed && isSwitchBlockObjectId(placed.id)
    ? normalizeRhythmBeatDivision(placed.rhythmBeatDivision)
    : null;
}

export function getPlacedNoteScaleDegree(
  placed: Pick<PlacedObject, 'id' | 'noteScaleDegree'> | null | undefined,
): number | null {
  return placed && placed.id === BOUNCE_PAD_OBJECT_ID
    ? normalizeNoteScaleDegree(placed.noteScaleDegree)
    : null;
}

export function getPlacedNoteInstrument(
  placed: Pick<PlacedObject, 'id' | 'noteScaleDegree' | 'noteInstrument'> | null | undefined,
): MusicalNoteInstrument | null {
  if (!placed || getPlacedNoteScaleDegree(placed) === null) return null;
  return normalizeNoteInstrument(placed.noteInstrument) ?? 'triangle';
}

export function getPlacedObjectLayer(
  placed: Pick<PlacedObject, 'layer'> | null | undefined
): LayerName {
  if (placed?.layer === 'background' || placed?.layer === 'terrain' || placed?.layer === 'foreground') {
    return placed.layer;
  }

  return 'terrain';
}

export function createPlacedObjectInstanceId(): string {
  const maybeCrypto = (globalThis as { crypto?: Crypto }).crypto;
  if (maybeCrypto?.randomUUID) {
    return `obj_${maybeCrypto.randomUUID()}`;
  }

  return `obj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createLegacyPlacedObjectInstanceId(
  placed: Pick<PlacedObject, 'id' | 'x' | 'y' | 'facing' | 'layer'>,
  index: number,
): string {
  const facing = placed.facing === 'left' || placed.facing === 'right' ? placed.facing : 'none';
  return `legacy_${index}_${placed.id}_${Math.round(placed.x)}_${Math.round(placed.y)}_${facing}_${getPlacedObjectLayer(placed)}`;
}

export function getPlacedObjectInstanceId(
  placed: Pick<PlacedObject, 'id' | 'x' | 'y' | 'facing' | 'layer' | 'instanceId'>,
  index: number,
): string {
  if (typeof placed.instanceId === 'string' && placed.instanceId.trim()) {
    return placed.instanceId;
  }

  return createLegacyPlacedObjectInstanceId(placed, index);
}

export function isPressurePlateTriggerId(id: string): id is 'floor_trigger' {
  return id === 'floor_trigger';
}

function isFluidSensorObjectId(id: string): id is typeof FLUID_SENSOR_OBJECT_ID {
  return id === FLUID_SENSOR_OBJECT_ID;
}

export function isPortalGunObjectId(id: string): id is typeof PORTAL_GUN_OBJECT_ID {
  return id === PORTAL_GUN_OBJECT_ID;
}

export function isPhaseFizzlerObjectId(id: string): id is typeof PHASE_FIZZLER_OBJECT_ID {
  return id === PHASE_FIZZLER_OBJECT_ID;
}

export function isBlockSwitchObjectId(id: string): id is typeof BLOCK_SWITCH_OBJECT_ID {
  return id === BLOCK_SWITCH_OBJECT_ID;
}

export function isSwitchBlockObjectId(id: string): id is SwitchBlockObjectId {
  return (SWITCH_BLOCK_OBJECT_IDS as readonly string[]).includes(id);
}

export function isSwitchBlockInitiallyActive(id: string): boolean {
  return id === SWITCH_BLOCK_ON_OBJECT_ID;
}

export function getBlockSwitchRuntimeTextureKey(redActive: boolean): string {
  return redActive ? BLOCK_SWITCH_RED_ACTIVE_TEXTURE_KEY : BLOCK_SWITCH_OBJECT_ID;
}

export function canPlacedObjectTriggerOtherObjects(
  placed: Pick<PlacedObject, 'id'> | null | undefined
): boolean {
  return isPressurePlateTriggerId(placed?.id ?? '') || isFluidSensorObjectId(placed?.id ?? '');
}

export function isMovingPlatformObjectId(id: string): id is typeof MOVING_PLATFORM_OBJECT_ID {
  return id === MOVING_PLATFORM_OBJECT_ID;
}

export function isMovingPlatformEndpointObjectId(
  id: string,
): id is typeof MOVING_PLATFORM_ENDPOINT_OBJECT_ID {
  return id === MOVING_PLATFORM_ENDPOINT_OBJECT_ID;
}

export function isPortalObjectId(id: string): id is PortalObjectId {
  return (PORTAL_OBJECT_IDS as readonly string[]).includes(id);
}

export function getOppositePortalObjectId(id: string): PortalObjectId | null {
  if (id === PORTAL_A_OBJECT_ID) {
    return PORTAL_B_OBJECT_ID;
  }
  if (id === PORTAL_B_OBJECT_ID) {
    return PORTAL_A_OBJECT_ID;
  }
  return null;
}

export function canPlacedObjectUseObjectLink(
  placed: Pick<PlacedObject, 'id'> | null | undefined
): boolean {
  if (!placed) {
    return false;
  }

  return (
    canPlacedObjectTriggerOtherObjects(placed) ||
    isMovingPlatformObjectId(placed.id) ||
    isPortalObjectId(placed.id)
  );
}

export function canPlacedObjectBeLinkedObjectTarget(
  source: Pick<PlacedObject, 'id'> | null | undefined,
  target: Pick<PlacedObject, 'id'> | null | undefined,
): boolean {
  if (!source || !target) {
    return false;
  }

  if (canPlacedObjectTriggerOtherObjects(source)) {
    return canPlacedObjectBePressurePlateTarget(target);
  }

  if (isMovingPlatformObjectId(source.id)) {
    return isMovingPlatformEndpointObjectId(target.id);
  }

  if (isPortalObjectId(source.id)) {
    return getOppositePortalObjectId(source.id) === target.id;
  }

  return false;
}

export function canPlacedObjectBePressurePlateTarget(
  placed: Pick<PlacedObject, 'id'> | null | undefined
): placed is Pick<PlacedObject, 'id'> & { id: PressurePlateTargetObjectId } {
  if (!placed) {
    return false;
  }

  return (PRESSURE_PLATE_TARGET_OBJECT_IDS as readonly string[]).includes(placed.id);
}

export function canPlacedObjectBeContainer<T extends Pick<PlacedObject, 'id'>>(
  placed: T | null | undefined
): placed is T & { id: ContainerObjectId } {
  if (!placed) {
    return false;
  }

  return (CONTAINER_OBJECT_IDS as readonly string[]).includes(placed.id);
}

export function canObjectBeStoredInContainer(
  containerId: string,
  objectConfig: Pick<GameObjectConfig, 'category' | 'id' | 'interaction'> | null | undefined,
): boolean {
  if (!objectConfig) {
    return false;
  }

  if (objectConfig.id === LOST_SONG_OBJECT_ID) return false;

  if (containerId === 'cage') {
    return objectConfig.category === 'enemy' || isPushableObjectConfig(objectConfig);
  }
  if (containerId === 'treasure_chest' || containerId === 'brick_box' || containerId === 'crate') {
    return objectConfig.category === 'collectible';
  }

  return false;
}

export function placedObjectContributesToCategory(
  placed: Pick<PlacedObject, 'id' | 'containedObjectId' | 'customSpriteKind'>,
  category: ObjectCategory,
): boolean {
  const directConfig = getObjectById(placed.id);
  if (directConfig?.category === category) {
    return category !== 'collectible' || directConfig.countsTowardGoals !== false;
  }
  if (
    isCustomSpriteObjectId(placed.id) &&
    placed.customSpriteKind &&
    getCustomSpriteCategory(placed.customSpriteKind) === category
  ) {
    return true;
  }

  if (!canPlacedObjectBeContainer(placed) || !placed.containedObjectId) {
    return false;
  }

  const containedConfig = getObjectById(placed.containedObjectId);
  return containedConfig?.category === category;
}
