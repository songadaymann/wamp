import type Phaser from 'phaser';
import { SWORDSMAN_AI_OBJECT_ID } from '../../../enemies/swordsmanAi';
import { isPoliceEnemyObjectId } from '../../../enemies/policeEnemy';
import {
  DEFAULT_SWORDSMAN_DEFEAT_MODE,
  DEFAULT_SWORDSMAN_OBJECTIVE_MODE,
  type SwordsmanDefeatMode,
  type SwordsmanObjectiveMode,
} from '../../../enemies/swordsmanObjectives';
import type { LoadedFullRoom } from '../worldStreaming';
import type { LoadedRoomObject } from './model';
import type {
  LiveObjectSwordsmanController,
  LiveObjectSwordsmanControllerOptions,
} from './swordsmanController';

type SwordsmanControllerModule = {
  LiveObjectSwordsmanController: typeof LiveObjectSwordsmanController;
};

/**
 * Loads the Sword Hunter / Police AI controller (and its ramp-chase & traversal
 * planners) outside the startup bundle (F325). Loading begins as soon as any
 * room hydrates a Sword Hunter or Police enemy, or on the first AI update tick.
 */
export class LazySwordsmanController<TEdgeWall = unknown> {
  private controller: LiveObjectSwordsmanController<TEdgeWall> | null = null;
  private pendingLoad: Promise<void> | null = null;

  constructor(
    private readonly options: LiveObjectSwordsmanControllerOptions<TEdgeWall>,
    private readonly load: () => Promise<SwordsmanControllerModule> = () => import('./swordsmanController'),
  ) {}

  ensureLoadedForObjectId(objectId: string): void {
    if (objectId === SWORDSMAN_AI_OBJECT_ID || isPoliceEnemyObjectId(objectId)) {
      void this.ensureLoaded();
    }
  }

  ensureLoaded(): Promise<void> {
    if (this.controller) return Promise.resolve();
    if (this.pendingLoad) return this.pendingLoad;
    this.pendingLoad = this.load()
      .then(({ LiveObjectSwordsmanController: Controller }) => {
        this.controller = new Controller(this.options);
      })
      .catch((error: unknown) => {
        this.pendingLoad = null;
        console.error('Sword Hunter / Police AI controller failed to load.', error);
      });
    return this.pendingLoad;
  }

  updateEnemy(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
  ): void {
    if (!this.controller) {
      void this.ensureLoaded();
      return;
    }
    this.controller.updateEnemy(loadedRoom, liveObject);
  }

  getObjectiveMode(liveObject: LoadedRoomObject): SwordsmanObjectiveMode {
    return this.controller
      ? this.controller.getObjectiveMode(liveObject)
      : (liveObject.runtime.aiObjectiveMode ?? DEFAULT_SWORDSMAN_OBJECTIVE_MODE);
  }

  getDefeatMode(liveObject: LoadedRoomObject): SwordsmanDefeatMode {
    return this.controller
      ? this.controller.getDefeatMode(liveObject)
      : (liveObject.runtime.aiDefeatMode ?? DEFAULT_SWORDSMAN_DEFEAT_MODE);
  }

  swordCanDamagePlayer(
    loadedRoom: LoadedFullRoom<LoadedRoomObject, TEdgeWall>,
    liveObject: LoadedRoomObject,
    playerBody: Phaser.Physics.Arcade.Body,
  ): boolean {
    return this.controller?.swordCanDamagePlayer(loadedRoom, liveObject, playerBody) ?? false;
  }

  resetFacingMemory(liveObject: LoadedRoomObject, directionX: number): void {
    if (this.controller) {
      this.controller.resetFacingMemory(liveObject, directionX);
    } else {
      liveObject.runtime.directionX = directionX >= 0 ? 1 : -1;
    }
  }

  applyFacing(
    liveObject: LoadedRoomObject,
    body: Phaser.Physics.Arcade.Body | null,
    directionX: number,
    options: { force?: boolean } = {},
  ): void {
    if (this.controller) {
      this.controller.applyFacing(liveObject, body, directionX, options);
      return;
    }
    const dir = directionX >= 0 ? 1 : -1;
    liveObject.runtime.directionX = dir;
    liveObject.sprite.setFlipX(dir < 0);
  }
}
