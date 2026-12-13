import type Phaser from 'phaser';
import type { RoomLightingEmitter } from '../lighting/model';
import type { RoomSnapshotView } from '../persistence/roomModel';
import type { LoadedRoomObject } from '../scenes/overworld/liveObjects/model';
import type { LoadedFullRoom } from '../scenes/overworld/worldStreaming';
import type { TetherVibeRuntime } from './tetherVibeRuntime';

export interface TetherVibePortalLight {
  x: number;
  y: number;
  color: 'blue' | 'orange';
  bloom: number;
}

interface TetherVibeFluidLight {
  x: number;
  y: number;
  radius: number;
  color: number;
  kind: 'water' | 'acid' | 'lava';
}

export interface TetherVibeSplashEvent {
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  kind: 'water' | 'acid' | 'lava' | 'portal';
  intensity?: number;
  color?: number;
}

export interface TetherVibeSpatialSnapshot {
  portals: readonly TetherVibePortalLight[];
  fluidLights: readonly TetherVibeFluidLight[];
  splashes: readonly TetherVibeSplashEvent[];
}

export interface TetherVibeFrameInput<TObject = LoadedRoomObject, TEdgeWall = unknown> {
  inPlayMode: boolean;
  room: RoomSnapshotView | null;
  loadedRoom: LoadedFullRoom<TObject, TEdgeWall> | null;
  roomOrigin: { x: number; y: number } | null;
  playerBody: Phaser.Physics.Arcade.Body | null;
  playerSprite: Phaser.GameObjects.Sprite | null;
  inWater: boolean;
  hasNativeDarkLighting: boolean;
  staticLightingEmitters: readonly RoomLightingEmitter[];
  beatPulse: number;
  nowMs: number;
  spatialSnapshot: TetherVibeSpatialSnapshot | null;
}

/**
 * Boot-safe lazy wrapper for TetherVibeRuntime so the full atmosphere, water reflections,
 * chromatic ripples, 3-layer splashes, and live tuner load on demand in Play mode without
 * adding weight to WAMP's startup bundle.
 */
export class LazyTetherVibeController<TObject = LoadedRoomObject, TEdgeWall = unknown> {
  private instance: TetherVibeRuntime | null = null;
  private loading = false;
  private destroyed = false;

  constructor(private readonly scene: Phaser.Scene) {}

  syncFrame(input: TetherVibeFrameInput<TObject, TEdgeWall>): void {
    if (this.destroyed) return;
    if (this.instance) {
      this.instance.syncFrame(input as TetherVibeFrameInput<LoadedRoomObject, unknown>);
      return;
    }
    if (!input.inPlayMode || this.loading) return;
    this.beginLoad(input);
  }

  reset(): void {
    this.instance?.reset();
  }

  destroy(): void {
    this.destroyed = true;
    this.instance?.destroy();
    this.instance = null;
  }

  private beginLoad(initialInput: TetherVibeFrameInput<TObject, TEdgeWall>): void {
    this.loading = true;
    void import('./tetherVibeRuntime')
      .then(({ TetherVibeRuntime }) => {
        if (this.destroyed) return;
        this.instance = new TetherVibeRuntime(this.scene);
        if (initialInput.inPlayMode) {
          this.instance.syncFrame(initialInput as TetherVibeFrameInput<LoadedRoomObject, unknown>);
        }
      })
      .catch((error) => {
        this.loading = false;
        console.warn('Failed to load Tether vibe runtime.', error);
      });
  }
}
