import { ROOM_PX_HEIGHT, ROOM_PX_WIDTH } from '../../config';
import { roomLightingUsesDynamicOverlay, type RoomLightingEmitter } from '../../lighting/model';
import { resolvePlayerAuraDarkAuraDiameter } from '../../lighting/presets';
import type { RoomLightingController } from '../../lighting/controller';
import type { RoomCoordinates, RoomSnapshot, RoomSnapshotView } from '../../persistence/roomModel';
import {
  LazyTetherVibeController,
  type TetherVibeSpatialSnapshot,
} from '../../visuals/tetherVibeLoader';
import type { RoomWeatherController } from '../../weather/controller';
import { getCachedRoomWeatherSurfaceSegments } from '../../weather/surfaces';
import type { OverworldMode } from '../sceneData';
import type { GoalRunState } from './goalRuns';
import type { SelectedCellState } from './hudViewModel';
import type { LoadedRoomObject } from './liveObjects/model';
import { OverworldMusicReactiveController } from './musicReactiveController';
import type { OverworldPresenceController } from './presence';
import type { MultiplayerRemotePlayerRenderer } from './multiplayerRemotePlayerRenderer';
import { buildAmbientRoomLightingBounds } from './lighting';
import type { LoadedFullRoom } from './worldStreaming';

export interface OverworldRoomAtmosphereHost<TObject = unknown, TEdgeWall = unknown> {
  scene?: Phaser.Scene;
  getMode(): OverworldMode;
  getPlayer(): Phaser.GameObjects.GameObject | null;
  getPlayerSprite?(): Phaser.GameObjects.Sprite | null;
  getPlayerBody(): Phaser.Physics.Arcade.Body | null;
  getPlayerHeight(): number;
  getCurrentRoomCoordinates(): RoomCoordinates;
  getRoomSnapshotViewForCoordinates(coordinates: RoomCoordinates): RoomSnapshotView | null;
  getLoadedFullRoomById(roomId: string): LoadedFullRoom<TObject, TEdgeWall> | null;
  getRoomOrigin(coordinates: RoomCoordinates): { x: number; y: number };
  getCellStateAt(coordinates: RoomCoordinates): SelectedCellState;
  getPresenceController(): OverworldPresenceController;
  getPvpInstanceRenderer(): MultiplayerRemotePlayerRenderer;
  getLightingController(): RoomLightingController;
  getWeatherController(): RoomWeatherController;
  isPlayerInWater?(): boolean;
  consumeSpatialVibeSnapshot?(roomId: string): TetherVibeSpatialSnapshot | null;
  getCurrentGoalRun?(): GoalRunState | null;
  getGameplayNowMs?(): number;
}

function isGoalRunUrgent(run: GoalRunState | null): boolean {
  if (!run || run.result !== 'active') return false;
  const limitMs =
    run.goal.type === 'survival'
      ? run.goal.durationMs
      : run.goal.type === 'npc_quest'
        ? (run.goal.questType === 'protect' ? run.goal.durationMs : null)
        : run.goal.timeLimitMs;
  if (limitMs === null || limitMs <= 0) return false;
  const remainingMs = limitMs - run.elapsedMs;
  return remainingMs > 0 && remainingMs <= 5_000;
}

export class OverworldRoomAtmosphereController<TObject = LoadedRoomObject, TEdgeWall = unknown> {
  private readonly musicReactive = new OverworldMusicReactiveController();
  private readonly tetherVibe: LazyTetherVibeController<TObject, TEdgeWall> | null;

  constructor(private readonly host: OverworldRoomAtmosphereHost<TObject, TEdgeWall>) {
    this.tetherVibe = host.scene ? new LazyTetherVibeController<TObject, TEdgeWall>(host.scene) : null;
    host.scene?.events?.once?.('destroy', () => {
      this.tetherVibe?.destroy();
    });
  }

  nextCollectPlaybackRate(nowMs: number): number {
    return this.musicReactive.nextCollectPlaybackRate(nowMs);
  }

  nextStompPlaybackRate(nowMs: number): number {
    return this.musicReactive.nextStompPlaybackRate(nowMs);
  }

  getMusicBeatState() {
    return this.musicReactive.getBeatState();
  }

  reset(): void {
    this.musicReactive.reset();
    this.tetherVibe?.reset();
  }

  updateRoomLighting(): void {
    const player = this.host.getPlayer();
    const playerBody = this.host.getPlayerBody();
    const inPlayMode = this.host.getMode() === 'play' && Boolean(player) && Boolean(playerBody);
    const currentRoom = inPlayMode
      ? this.host.getRoomSnapshotViewForCoordinates(this.host.getCurrentRoomCoordinates())
      : null;
    const currentLoadedRoom = currentRoom ? this.host.getLoadedFullRoomById(currentRoom.id) : null;
    const beatState = this.musicReactive.syncFrame({
      inPlayMode,
      inWater: inPlayMode && this.host.isPlayerInWater?.() === true,
      isUrgentTimer: inPlayMode && isGoalRunUrgent(this.host.getCurrentGoalRun?.() ?? null),
      gameplayNowMs: this.host.getGameplayNowMs?.() ?? 0,
      currentRoomObjects: (currentLoadedRoom?.liveObjects as readonly LoadedRoomObject[] | undefined) ?? null,
    });
    const beatPulse = beatState.active ? beatState.beatPulse : 0;
    const inWater = inPlayMode && this.host.isPlayerInWater?.() === true;
    const roomOrigin = currentRoom ? this.host.getRoomOrigin(currentRoom.coordinates) : null;
    const hasNativeDarkLighting = Boolean(
      currentRoom && roomLightingUsesDynamicOverlay(currentRoom.lighting),
    );

    this.tetherVibe?.syncFrame({
      inPlayMode,
      room: currentRoom,
      loadedRoom: currentLoadedRoom,
      roomOrigin,
      playerBody,
      playerSprite: this.host.getPlayerSprite?.() ?? null,
      inWater,
      hasNativeDarkLighting,
      staticLightingEmitters: currentLoadedRoom?.staticLighting.emitters ?? [],
      beatPulse,
      nowMs: this.host.getGameplayNowMs?.() ?? 0,
      spatialSnapshot: currentRoom
        ? (this.host.consumeSpatialVibeSnapshot?.(currentRoom.id) ?? null)
        : null,
    });

    // Most rooms have no dynamic lighting: skip building emitters and ambient bounds every frame (F012).
    if (!currentRoom || !playerBody || !hasNativeDarkLighting || !roomOrigin) {
      this.host.getLightingController().sync({
        roomId: currentRoom?.id ?? null,
        bounds: null,
        lighting: currentRoom?.lighting ?? null,
        emitters: [],
        ambientBounds: [],
      });
      return;
    }

    const playerHeight = this.host.getPlayerHeight();
    const playerRevealRadiusPx = resolvePlayerAuraDarkAuraDiameter(currentRoom.lighting.radius) * 0.5;
    const ghostEmitters: RoomLightingEmitter[] = Array.from(
      this.host.getPresenceController().getRenderedGhostsByConnectionId().values(),
    )
      .filter((ghost) => ghost.presence.roomId === currentRoom.id && ghost.sprite.visible)
      .map((ghost) => ({
        sourceType: 'ghost',
        x: ghost.sprite.x,
        y: ghost.sprite.y - playerHeight * 0.65,
        revealRadiusPx: playerRevealRadiusPx,
      }));
    const pvpOpponentCenter = this.host.getPvpInstanceRenderer().getOpponentCenter();
    const pvpOpponentEmitters: RoomLightingEmitter[] = pvpOpponentCenter
      ? [{
          sourceType: 'ghost',
          x: pvpOpponentCenter.x,
          y: pvpOpponentCenter.y,
          revealRadiusPx: playerRevealRadiusPx,
        }]
      : [];
    const emitters: RoomLightingEmitter[] = [
      {
        sourceType: 'player',
        x: playerBody.center.x,
        y: playerBody.bottom - playerHeight * 0.65,
        revealRadiusPx: playerRevealRadiusPx,
      },
      ...ghostEmitters,
      ...pvpOpponentEmitters,
      ...(currentLoadedRoom?.staticLighting.emitters ?? []),
    ];
    this.host.getLightingController().sync({
      roomId: currentRoom.id,
      bounds: {
        x: roomOrigin.x,
        y: roomOrigin.y,
        width: ROOM_PX_WIDTH,
        height: ROOM_PX_HEIGHT,
      },
      lighting: currentRoom.lighting as RoomSnapshot['lighting'],
      emitters,
      ambientBounds: buildAmbientRoomLightingBounds({
        roomCoordinates: currentRoom.coordinates,
        roomWidth: ROOM_PX_WIDTH,
        roomHeight: ROOM_PX_HEIGHT,
        getCellStateAt: (coordinates) => this.host.getCellStateAt(coordinates),
        getRoomOrigin: (coordinates) => this.host.getRoomOrigin(coordinates),
      }),
      debugCounts: {
        playerGhostEmitterCount: 1 + ghostEmitters.length,
        staticObjectEmitterCount: currentLoadedRoom?.staticLighting.objectCount ?? 0,
        staticTileEmitterCount: currentLoadedRoom?.staticLighting.tileCount ?? 0,
      },
      backgroundId: currentRoom.background,
      beatPulse,
    });
  }

  updateRoomWeather(): void {
    const player = this.host.getPlayer();
    const playerBody = this.host.getPlayerBody();
    if (this.host.getMode() !== 'play' || !player || !playerBody) {
      this.host.getWeatherController().sync({
        roomId: null,
        bounds: null,
        weather: null,
      });
      return;
    }

    const currentRoom = this.host.getRoomSnapshotViewForCoordinates(
      this.host.getCurrentRoomCoordinates(),
    );
    if (!currentRoom) {
      this.host.getWeatherController().sync({
        roomId: null,
        bounds: null,
        weather: null,
      });
      return;
    }

    const roomOrigin = this.host.getRoomOrigin(currentRoom.coordinates);
    this.host.getWeatherController().sync({
      roomId: currentRoom.id,
      bounds: {
        x: roomOrigin.x,
        y: roomOrigin.y,
        width: ROOM_PX_WIDTH,
        height: ROOM_PX_HEIGHT,
      },
      weather: currentRoom.weather as RoomSnapshot['weather'],
      surfaces: currentRoom.weather.mode === 'rain'
        ? getCachedRoomWeatherSurfaceSegments(currentRoom, roomOrigin)
        : [],
      backgroundId: currentRoom.background,
    });
  }
}
