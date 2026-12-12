import type { Goal, GoalMarkerPoint, GoalType } from '../goals/goalSchema';
import { isCoopPressurePlate } from '../placedObjects/coopPressurePlates';
import {
  LAYER_NAMES,
  getPlacedNoteInstrument,
  getPlacedNoteScaleDegree,
  getPlacedObjectInstanceId,
  getPlacedObjectLayer,
  getPlacedRhythmBeatDivision,
  type LayerName,
  type PlacedObject,
} from '../config';
import { normalizePlayerHearts, type PlayerHearts } from '../player/hearts';
import { getPlacedBossHitPoints } from '../enemies/boss';
import {
  normalizeSwordsmanDefeatMode,
  normalizeSwordsmanObjectiveMode,
} from '../enemies/swordsmanObjectives';
import {
  getPlacedPoliceBehaviorMode,
  getPlacedPolicePatrolShoots,
} from '../enemies/policeEnemy';
import { normalizeRoomGoal, type RoomGoal } from '../goals/roomGoals';
import { normalizePlacedRollingBall } from '../config/rollingBall';
import { normalizePlacedTriangle } from '../config/trianglePiece';
import { getPlacedObjectSignText } from '../signs/model';
import { normalizeCustomSpriteDefinitions } from '../customSprites/model';
import { getPlacedObjectPathTargetIds } from '../placedObjects/objectPaths';
import {
  getPlacedNpcDefeatMode,
  getPlacedNpcMode,
  getPlacedNpcName,
  normalizeNpcCanJumpFall,
  normalizeNpcFriendlyFire,
  normalizeNpcPlayerCollision,
  normalizeNpcPushable,
} from '../npcs/model';
import type { RoomRecord, RoomSnapshot, RoomVersionRecord } from './roomModel';
import { getLeaderboardRankingMode } from '../runs/scoring';
import type { LeaderboardRankingMode } from '../runs/model';
import { hasCoopPressurePlates } from '../placedObjects/coopPressurePlates';
import { getBossChallengeSignature } from '../enemies/boss';

/**
 * Everything leaderboard lineage and rating windows need from a published version,
 * so hot paths can work from these facts instead of loading every snapshot. Bump
 * ROOM_VERSION_FACTS_VERSION whenever the fingerprint or any fact changes meaning;
 * stored facts from another version are recomputed.
 */
export const ROOM_VERSION_FACTS_VERSION = 1;

export interface RoomVersionFacts {
  /** Hash of buildRoomVersionFingerprint: equal for gameplay-identical versions. */
  fingerprint: string;
  snapshotId: string;
  hasGoal: boolean;
  goalType: RoomGoal['type'] | null;
  rankingMode: LeaderboardRankingMode | null;
  hasCoopPlates: boolean;
  playerHearts: number;
  bossSignature: string;
}

/** A published version described by its facts, without its snapshot. */
export type RoomVersionMeta = Omit<RoomVersionRecord, 'snapshot'> & {
  facts: RoomVersionFacts;
  /** Weighted change from the previous published version (1 for the first). */
  changeFromPrevious: number;
};

export type RoomVersionSource = RoomVersionRecord | RoomVersionMeta;

/**
 * A room as ranking code reads it: either a full record (versions with snapshots) or a
 * ranking record (version facts plus a few preloaded snapshots).
 */
export type RoomRecordView = Omit<RoomRecord, 'versions'> & {
  versions: readonly RoomVersionSource[];
  versionSnapshots?: ReadonlyMap<number, RoomSnapshot>;
};

/** A version's snapshot if this view holds it. */
export function findRoomVersionSnapshot(record: RoomRecordView, version: number): RoomSnapshot | null {
  if (record.published?.version === version) return record.published;
  const entry = record.versions.find((candidate) => candidate.version === version);
  if (entry && 'snapshot' in entry) return entry.snapshot;
  return record.versionSnapshots?.get(version) ?? null;
}

export function computeRoomVersionFacts(snapshot: RoomSnapshot): RoomVersionFacts {
  return {
    fingerprint: hashFingerprint(buildRoomVersionFingerprint(snapshot)),
    snapshotId: snapshot.id,
    hasGoal: snapshot.goal !== null,
    goalType: snapshot.goal?.type ?? null,
    rankingMode: snapshot.goal ? getLeaderboardRankingMode(snapshot.goal) : null,
    hasCoopPlates: hasCoopPressurePlates(snapshot.placedObjects),
    playerHearts: normalizePlayerHearts(snapshot.playerHearts),
    bossSignature: getBossChallengeSignature(snapshot.placedObjects),
  };
}

const factsBySnapshot = new WeakMap<RoomSnapshot, RoomVersionFacts>();

export function getRoomVersionFacts(version: RoomVersionSource): RoomVersionFacts {
  if ('facts' in version) return version.facts;
  let facts = factsBySnapshot.get(version.snapshot);
  if (!facts) {
    facts = computeRoomVersionFacts(version.snapshot);
    factsBySnapshot.set(version.snapshot, facts);
  }
  return facts;
}

/** Two independent 32-bit FNV-1a passes: a stable 64-bit key for a fingerprint string. */
function hashFingerprint(value: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ value.length;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x5bd1e995);
    b ^= b >>> 15;
  }
  return `${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`;
}

type CanonicalGoalPayload =
  | {
      type: 'reach_exit';
      exit: [number, number] | null;
      timeLimitMs: number | null;
    }
  | {
      type: 'collect_target';
      requiredCount: number;
      timeLimitMs: number | null;
    }
  | {
      type: 'collect_race';
      timeLimitMs: number | null;
    }
  | {
      type: 'defeat_all';
      timeLimitMs: number | null;
    }
  | {
      type: 'checkpoint_sprint';
      checkpoints: Array<[number, number]>;
      finish: [number, number] | null;
      timeLimitMs: number | null;
    }
  | {
      type: 'survival';
      durationMs: number;
    }
  | {
      type: 'npc_quest';
      questType: string;
      npcInstanceId: string | null;
      durationMs: number;
      requiredCount: number;
      destination: [number, number] | null;
    };

type CanonicalPlacedObjectPayload = {
  id: string;
  x: number;
  y: number;
  layer: LayerName;
  facing: 'left' | 'right' | 'none';
  customSpriteKind: string | null;
  containedObjectId: string | null;
  swordsmanObjectiveMode: string | null;
  swordsmanDefeatMode: string | null;
  bossHitPoints?: number;
  coopPlate?: boolean;
  policeBehaviorMode: string | null;
  policePatrolShoots: boolean | null;
  signText: string | null;
  npcMode: string | null;
  npcPushable: boolean | null;
  npcCanJumpFall: boolean | null;
  npcPlayerCollision: boolean | null;
  npcFriendlyFire: boolean | null;
  npcName: string | null;
  npcDefeatMode: string | null;
  triggerTarget: string | null;
  linkedTargets: string[];
  ballGraphic?: string;
  ballWeight?: number;
  ballHurtEnemies?: boolean;
  ballHurtFriendlies?: boolean;
  ballHurtPlayer?: boolean;
  ballPushable?: boolean;
  triangleLegX?: number;
  triangleLegY?: number;
  triangleFill?: string;
  triangleStroke?: string;
  triangleTileFill?: boolean;
  triangleTileMode?: string;
  triangleTileSlopeOnly?: boolean;
  triangleStrokeOn?: boolean;
  triangleBackgroundOn?: boolean;
  triangleTileFlipX?: string;
  triangleTileFlipY?: string;
  triangleTileGids?: number[];
  rhythmBeatDivision?: number;
  noteScaleDegree?: number;
  noteInstrument?: string;
};

type CanonicalRoomFingerprintPayload = {
  cameraMode?: 'room';
  pitsAreDeadly?: true;
  playerHearts?: PlayerHearts;
  goal: CanonicalGoalPayload | null;
  goalIntroText: string | null;
  spawnPoint: [number, number] | null;
  tileData: Record<LayerName, number[]>;
  smartTerrain: RoomSnapshot['smartTerrain'];
  placedObjects: CanonicalPlacedObjectPayload[];
  customSprites: Array<{
    id: string;
    name: string;
    size: number;
    kind: string;
    pixels: Array<string | null>;
  }>;
};

export interface RoomVersionEquivalenceGroup {
  representativeVersion: number;
  versions: number[];
  latestVersion: number;
  hasGoal: boolean;
}

export interface RoomVersionLineageEntry {
  version: number;
  fingerprint: string;
  representativeVersion: number;
  equivalentVersions: number[];
  latestEquivalentVersion: number;
  sameAsVersion: number | null;
  isRepresentative: boolean;
  isCanonical: boolean;
  inCanonicalGroup: boolean;
  groupContainsCurrentPublished: boolean;
  hasGoal: boolean;
}

export interface RoomVersionLineage {
  currentPublishedVersion: number | null;
  canonicalVersion: number | null;
  canonicalRepresentativeVersion: number | null;
  groups: RoomVersionEquivalenceGroup[];
  byVersion: Map<number, RoomVersionLineageEntry>;
}

export function buildRoomVersionFingerprint(snapshot: RoomSnapshot): string {
  const payload: CanonicalRoomFingerprintPayload = {
    ...(snapshot.cameraMode === 'room' ? { cameraMode: 'room' as const } : {}),
    ...(snapshot.pitsAreDeadly === true ? { pitsAreDeadly: true as const } : {}),
    ...(normalizePlayerHearts(snapshot.playerHearts) > 1 ? { playerHearts: normalizePlayerHearts(snapshot.playerHearts) } : {}),
    goal: normalizeGoalForFingerprint(snapshot.goal),
    goalIntroText: snapshot.goalIntroText ?? null,
    spawnPoint: snapshot.spawnPoint
      ? [Math.round(snapshot.spawnPoint.x), Math.round(snapshot.spawnPoint.y)]
      : null,
    tileData: buildTileFingerprint(snapshot),
    smartTerrain: snapshot.smartTerrain ?? undefined,
    placedObjects: buildPlacedObjectFingerprint(snapshot.placedObjects),
    customSprites: normalizeCustomSpriteDefinitions(snapshot.customSprites).map((sprite) => ({
      id: sprite.id,
      name: sprite.name,
      size: sprite.size,
      kind: sprite.kind,
      pixels: sprite.pixels,
    })),
  };

  return JSON.stringify(payload);
}

export function buildRoomVersionLineage(
  versions: readonly RoomVersionSource[],
  canonicalVersion: number | null,
  currentPublishedVersion: number | null = null
): RoomVersionLineage {
  const versionsAscending = [...versions].sort((left, right) => left.version - right.version);
  const versionsByFingerprint = new Map<string, RoomVersionSource[]>();

  for (const version of versionsAscending) {
    const fingerprint = getRoomVersionFacts(version).fingerprint;
    const bucket = versionsByFingerprint.get(fingerprint);
    if (bucket) {
      bucket.push(version);
    } else {
      versionsByFingerprint.set(fingerprint, [version]);
    }
  }

  const groups = Array.from(versionsByFingerprint.entries())
    .map<RoomVersionEquivalenceGroup>(([, bucket]) => {
      const sortedVersions = bucket.map((entry) => entry.version).sort((left, right) => left - right);
      const representativeVersion = sortedVersions[0] ?? 0;
      const latestVersion = sortedVersions[sortedVersions.length - 1] ?? representativeVersion;
      const representativeRecord = bucket.find((entry) => entry.version === representativeVersion) ?? bucket[0];

      return {
        representativeVersion,
        versions: sortedVersions,
        latestVersion,
        hasGoal: representativeRecord ? getRoomVersionFacts(representativeRecord).hasGoal : false,
      };
    })
    .sort((left, right) => left.representativeVersion - right.representativeVersion);

  const canonicalGroup =
    canonicalVersion === null
      ? null
      : groups.find((group) => group.versions.includes(canonicalVersion)) ?? null;
  const canonicalRepresentativeVersion = canonicalGroup?.representativeVersion ?? null;
  const groupByVersion = new Map<number, RoomVersionEquivalenceGroup>();
  const fingerprintByVersion = new Map<number, string>();

  for (const [fingerprint, bucket] of versionsByFingerprint.entries()) {
    const group =
      groups.find((entry) => entry.versions.includes(bucket[0]?.version ?? Number.NaN)) ?? null;
    if (!group) {
      continue;
    }

    for (const version of bucket) {
      groupByVersion.set(version.version, group);
      fingerprintByVersion.set(version.version, fingerprint);
    }
  }

  const byVersion = new Map<number, RoomVersionLineageEntry>();
  for (const version of versionsAscending) {
    const group = groupByVersion.get(version.version);
    if (!group) {
      continue;
    }

    byVersion.set(version.version, {
      version: version.version,
      fingerprint: fingerprintByVersion.get(version.version) ?? '',
      representativeVersion: group.representativeVersion,
      equivalentVersions: [...group.versions],
      latestEquivalentVersion: group.latestVersion,
      sameAsVersion: version.version === group.representativeVersion ? null : group.representativeVersion,
      isRepresentative: version.version === group.representativeVersion,
      isCanonical: canonicalVersion === version.version,
      inCanonicalGroup:
        canonicalRepresentativeVersion !== null &&
        canonicalRepresentativeVersion === group.representativeVersion,
      groupContainsCurrentPublished:
        currentPublishedVersion !== null && group.versions.includes(currentPublishedVersion),
      hasGoal: group.hasGoal,
    });
  }

  return {
    currentPublishedVersion,
    canonicalVersion,
    canonicalRepresentativeVersion,
    groups,
    byVersion,
  };
}

function buildTileFingerprint(snapshot: RoomSnapshot): Record<LayerName, number[]> {
  const tileData = {} as Record<LayerName, number[]>;
  for (const layerName of LAYER_NAMES) {
    tileData[layerName] = snapshot.tileData[layerName].flat().map((value) => Number(value));
  }
  return tileData;
}

function normalizeGoalForFingerprint(goal: RoomGoal | null): CanonicalGoalPayload | null {
  const normalized = normalizeRoomGoal(goal);
  if (!normalized) {
    return null;
  }

  return fingerprintGoal(normalized);
}

function buildPlacedObjectFingerprint(placedObjects: PlacedObject[]): CanonicalPlacedObjectPayload[] {
  const normalized = placedObjects.map((placed, index) => {
    const facing: CanonicalPlacedObjectPayload['facing'] =
      placed.facing === 'left' || placed.facing === 'right' ? placed.facing : 'none';
    const signature = buildPlacedObjectSignature(placed);
    return {
      containedObjectId:
        typeof placed.containedObjectId === 'string' && placed.containedObjectId.trim().length > 0
          ? placed.containedObjectId
          : null,
      customSpriteKind: placed.customSpriteKind ?? null,
      facing,
      id: placed.id,
      instanceId: getPlacedObjectInstanceId(placed, index),
      layer: getPlacedObjectLayer(placed),
      signText: getPlacedObjectSignText(placed),
      npcMode: placed.id === 'jimothy' ? getPlacedNpcMode(placed) : null,
      npcPushable:
        placed.id === 'jimothy'
          ? normalizeNpcPushable(placed.npcPushable, getPlacedNpcMode(placed))
          : null,
      npcCanJumpFall:
        placed.id === 'jimothy'
          ? normalizeNpcCanJumpFall(placed.npcCanJumpFall, getPlacedNpcMode(placed))
          : null,
      npcPlayerCollision:
        placed.id === 'jimothy'
          ? normalizeNpcPlayerCollision(placed.npcPlayerCollision)
          : null,
      npcFriendlyFire:
        placed.id === 'jimothy'
          ? normalizeNpcFriendlyFire(placed.npcFriendlyFire)
          : null,
      npcName: placed.id === 'jimothy' ? getPlacedNpcName(placed, 'Jimothy') : null,
      npcDefeatMode: placed.id === 'jimothy' ? getPlacedNpcDefeatMode(placed) : null,
      swordsmanObjectiveMode: normalizeSwordsmanObjectiveMode(placed.swordsmanObjectiveMode),
      swordsmanDefeatMode: normalizeSwordsmanDefeatMode(placed.swordsmanDefeatMode),
      bossHitPoints: getPlacedBossHitPoints(placed) ?? undefined,
      coopPlate: isCoopPressurePlate(placed) ? true : undefined,
      policeBehaviorMode: getPlacedPoliceBehaviorMode(placed),
      policePatrolShoots: getPlacedPoliceBehaviorMode(placed) === null
        ? null
        : getPlacedPolicePatrolShoots(placed),
      signature,
      triggerTargetInstanceId:
        typeof placed.triggerTargetInstanceId === 'string' && placed.triggerTargetInstanceId.trim().length > 0
          ? placed.triggerTargetInstanceId
          : null,
      linkedTargetInstanceIds: getPlacedObjectPathTargetIds(placed),
      utility: utilityFingerprintFields(placed),
      x: Math.round(placed.x),
      y: Math.round(placed.y),
    };
  });

  const normalizedSorted = [...normalized].sort(compareNormalizedPlacedObjects);
  const canonicalIdentityByInstanceId = new Map<string, string>();
  const signatureCounts = new Map<string, number>();
  for (const placed of normalizedSorted) {
    const nextIndex = (signatureCounts.get(placed.signature) ?? 0) + 1;
    signatureCounts.set(placed.signature, nextIndex);
    canonicalIdentityByInstanceId.set(placed.instanceId, `${placed.signature}#${nextIndex}`);
  }

  return normalized
    .map<CanonicalPlacedObjectPayload>((placed) => ({
      id: placed.id,
      x: placed.x,
      y: placed.y,
      layer: placed.layer,
      facing: placed.facing,
      customSpriteKind: placed.customSpriteKind,
      containedObjectId: placed.containedObjectId,
      swordsmanObjectiveMode: placed.swordsmanObjectiveMode,
      swordsmanDefeatMode: placed.swordsmanDefeatMode,
      ...(placed.bossHitPoints ? { bossHitPoints: placed.bossHitPoints } : {}),
      ...(placed.coopPlate ? { coopPlate: true } : {}),
      policeBehaviorMode: placed.policeBehaviorMode,
      policePatrolShoots: placed.policePatrolShoots,
      signText: placed.signText,
      npcMode: placed.npcMode,
      npcPushable: placed.npcPushable,
      npcCanJumpFall: placed.npcCanJumpFall,
      npcPlayerCollision: placed.npcPlayerCollision,
      npcFriendlyFire: placed.npcFriendlyFire,
      npcName: placed.npcName,
      npcDefeatMode: placed.npcDefeatMode,
      triggerTarget: placed.triggerTargetInstanceId
        ? canonicalIdentityByInstanceId.get(placed.triggerTargetInstanceId) ?? null
        : null,
      linkedTargets: placed.linkedTargetInstanceIds.map(
        (targetInstanceId) => canonicalIdentityByInstanceId.get(targetInstanceId) ?? targetInstanceId,
      ),
      ...placed.utility,
    }))
    .sort(compareCanonicalPlacedObjects);
}

function buildPlacedObjectSignature(placed: PlacedObject): string {
  const facing: CanonicalPlacedObjectPayload['facing'] =
    placed.facing === 'left' || placed.facing === 'right' ? placed.facing : 'none';
  return JSON.stringify({
    id: placed.id,
    x: Math.round(placed.x),
    y: Math.round(placed.y),
    layer: getPlacedObjectLayer(placed),
    facing,
    customSpriteKind: placed.customSpriteKind ?? null,
    containedObjectId:
      typeof placed.containedObjectId === 'string' && placed.containedObjectId.trim().length > 0
        ? placed.containedObjectId
        : null,
    swordsmanObjectiveMode: normalizeSwordsmanObjectiveMode(placed.swordsmanObjectiveMode),
    swordsmanDefeatMode: normalizeSwordsmanDefeatMode(placed.swordsmanDefeatMode),
    ...(getPlacedBossHitPoints(placed) ? { bossHitPoints: getPlacedBossHitPoints(placed)! } : {}),
    ...(isCoopPressurePlate(placed) ? { coopPlate: true } : {}),
    policeBehaviorMode: getPlacedPoliceBehaviorMode(placed),
    policePatrolShoots: getPlacedPoliceBehaviorMode(placed) === null
      ? null
      : getPlacedPolicePatrolShoots(placed),
    signText: getPlacedObjectSignText(placed),
    npcMode: placed.id === 'jimothy' ? getPlacedNpcMode(placed) : null,
    npcPushable:
      placed.id === 'jimothy'
        ? normalizeNpcPushable(placed.npcPushable, getPlacedNpcMode(placed))
        : null,
    npcCanJumpFall:
      placed.id === 'jimothy'
        ? normalizeNpcCanJumpFall(placed.npcCanJumpFall, getPlacedNpcMode(placed))
        : null,
    npcPlayerCollision:
      placed.id === 'jimothy'
        ? normalizeNpcPlayerCollision(placed.npcPlayerCollision)
        : null,
    npcFriendlyFire:
      placed.id === 'jimothy'
        ? normalizeNpcFriendlyFire(placed.npcFriendlyFire)
        : null,
    npcName: placed.id === 'jimothy' ? getPlacedNpcName(placed, 'Jimothy') : null,
    npcDefeatMode: placed.id === 'jimothy' ? getPlacedNpcDefeatMode(placed) : null,
    ...utilityFingerprintFields(placed),
  });
}

function utilityFingerprintFields(placed: PlacedObject): Partial<CanonicalPlacedObjectPayload> {
  const ball = normalizePlacedRollingBall(placed);
  const triangle = normalizePlacedTriangle(placed);
  const rhythmBeatDivision = getPlacedRhythmBeatDivision(placed);
  const noteScaleDegree = getPlacedNoteScaleDegree(placed);
  const noteInstrument = getPlacedNoteInstrument(placed);
  return {
    ...(ball
      ? {
          ballGraphic: ball.graphicId,
          ballWeight: ball.weight,
          ballHurtEnemies: ball.hurtEnemies,
          ballHurtFriendlies: ball.hurtFriendlies,
          ballHurtPlayer: ball.hurtPlayer,
          ballPushable: ball.pushable,
        }
      : {}),
    ...(triangle
      ? {
          triangleLegX: triangle.legX,
          triangleLegY: triangle.legY,
          triangleFill: triangle.fill,
          triangleStroke: triangle.stroke,
          triangleTileFill: triangle.tiles.fill,
          triangleTileMode: triangle.tiles.mode,
          triangleTileSlopeOnly: triangle.tiles.slopeOnly,
          triangleTileFlipX: triangle.tiles.flipX,
          triangleTileFlipY: triangle.tiles.flipY,
          triangleTileGids: triangle.tiles.gids,
          triangleStrokeOn: triangle.strokeOn,
          triangleBackgroundOn: triangle.backgroundOn,
        }
      : {}),
    ...(rhythmBeatDivision !== null ? { rhythmBeatDivision } : {}),
    ...(noteScaleDegree !== null ? { noteScaleDegree } : {}),
    ...(noteInstrument !== null ? { noteInstrument } : {}),
  };
}

function compareCanonicalPlacedObjects(
  left: CanonicalPlacedObjectPayload,
  right: CanonicalPlacedObjectPayload
): number {
  return (
    left.x - right.x ||
    left.y - right.y ||
    left.id.localeCompare(right.id) ||
    left.layer.localeCompare(right.layer) ||
    left.facing.localeCompare(right.facing) ||
    (left.customSpriteKind ?? '').localeCompare(right.customSpriteKind ?? '') ||
    (left.containedObjectId ?? '').localeCompare(right.containedObjectId ?? '') ||
    (left.swordsmanObjectiveMode ?? '').localeCompare(right.swordsmanObjectiveMode ?? '') ||
    (left.swordsmanDefeatMode ?? '').localeCompare(right.swordsmanDefeatMode ?? '') ||
    (left.bossHitPoints ?? 1) - (right.bossHitPoints ?? 1) ||
    Number(left.coopPlate ?? false) - Number(right.coopPlate ?? false) ||
    (left.policeBehaviorMode ?? '').localeCompare(right.policeBehaviorMode ?? '') ||
    Number(left.policePatrolShoots ?? false) - Number(right.policePatrolShoots ?? false) ||
    (left.signText ?? '').localeCompare(right.signText ?? '') ||
    Number(left.npcPlayerCollision ?? false) - Number(right.npcPlayerCollision ?? false) ||
    Number(left.npcFriendlyFire ?? false) - Number(right.npcFriendlyFire ?? false) ||
    (left.triggerTarget ?? '').localeCompare(right.triggerTarget ?? '') ||
    left.linkedTargets.join('|').localeCompare(right.linkedTargets.join('|')) ||
    (left.ballGraphic ?? '').localeCompare(right.ballGraphic ?? '') ||
    (left.ballWeight ?? 0) - (right.ballWeight ?? 0) ||
    (left.triangleLegX ?? 0) - (right.triangleLegX ?? 0) ||
    (left.triangleLegY ?? 0) - (right.triangleLegY ?? 0) ||
    (left.triangleFill ?? '').localeCompare(right.triangleFill ?? '') ||
    (left.triangleStroke ?? '').localeCompare(right.triangleStroke ?? '') ||
    Number(left.triangleTileFill ?? false) - Number(right.triangleTileFill ?? false) ||
    Number(left.triangleTileSlopeOnly ?? false) - Number(right.triangleTileSlopeOnly ?? false) ||
    Number(left.triangleStrokeOn ?? true) - Number(right.triangleStrokeOn ?? true) ||
    Number(left.triangleBackgroundOn ?? true) - Number(right.triangleBackgroundOn ?? true) ||
    (left.triangleTileMode ?? '').localeCompare(right.triangleTileMode ?? '') ||
    (left.triangleTileGids ?? []).join(',').localeCompare((right.triangleTileGids ?? []).join(',')) ||
    (left.rhythmBeatDivision ?? 0) - (right.rhythmBeatDivision ?? 0) ||
    (left.noteScaleDegree ?? -1) - (right.noteScaleDegree ?? -1) ||
    (left.noteInstrument ?? '').localeCompare(right.noteInstrument ?? '')
  );
}

function compareNormalizedPlacedObjects(
  left: {
    id: string;
    x: number;
    y: number;
    layer: LayerName;
    facing: CanonicalPlacedObjectPayload['facing'];
    containedObjectId: string | null;
    swordsmanObjectiveMode: string | null;
    swordsmanDefeatMode: string | null;
    bossHitPoints?: number;
  coopPlate?: boolean;
    policeBehaviorMode: string | null;
    policePatrolShoots: boolean | null;
    signText: string | null;
    signature: string;
  },
  right: {
    id: string;
    x: number;
    y: number;
    layer: LayerName;
    facing: CanonicalPlacedObjectPayload['facing'];
    containedObjectId: string | null;
    swordsmanObjectiveMode: string | null;
    swordsmanDefeatMode: string | null;
    bossHitPoints?: number;
  coopPlate?: boolean;
    policeBehaviorMode: string | null;
    policePatrolShoots: boolean | null;
    signText: string | null;
    signature: string;
  }
): number {
  return (
    left.signature.localeCompare(right.signature) ||
    left.x - right.x ||
    left.y - right.y ||
    left.id.localeCompare(right.id) ||
    left.layer.localeCompare(right.layer) ||
    left.facing.localeCompare(right.facing) ||
    (left.containedObjectId ?? '').localeCompare(right.containedObjectId ?? '') ||
    (left.swordsmanObjectiveMode ?? '').localeCompare(right.swordsmanObjectiveMode ?? '') ||
    (left.swordsmanDefeatMode ?? '').localeCompare(right.swordsmanDefeatMode ?? '') ||
    (left.bossHitPoints ?? 1) - (right.bossHitPoints ?? 1) ||
    Number(left.coopPlate ?? false) - Number(right.coopPlate ?? false) ||
    (left.policeBehaviorMode ?? '').localeCompare(right.policeBehaviorMode ?? '') ||
    Number(left.policePatrolShoots ?? false) - Number(right.policePatrolShoots ?? false) ||
    (left.signText ?? '').localeCompare(right.signText ?? '')
  );
}

/** Fingerprint field order and rounding are persisted version-family semantics. */
const GOAL_FINGERPRINT_RULES: { [K in GoalType]: (goal: Goal<GoalMarkerPoint, K>) => CanonicalGoalPayload } = {
  reach_exit: goal => {
    return {
      type: goal.type,
      exit: goal.exit ? [Math.round(goal.exit.x), Math.round(goal.exit.y)] : null,
      timeLimitMs: goal.timeLimitMs,
    };
  },
  collect_target: goal => {
    return {
      type: goal.type,
      requiredCount: goal.requiredCount,
      timeLimitMs: goal.timeLimitMs,
    };
  },
  collect_race: goal => {
    return {
      type: goal.type,
      timeLimitMs: goal.timeLimitMs,
    };
  },
  defeat_all: goal => {
    return {
      type: goal.type,
      timeLimitMs: goal.timeLimitMs,
    };
  },
  checkpoint_sprint: goal => {
    return {
      type: goal.type,
      checkpoints: goal.checkpoints.map((checkpoint) => [
        Math.round(checkpoint.x),
        Math.round(checkpoint.y),
      ]),
      finish: goal.finish
        ? [Math.round(goal.finish.x), Math.round(goal.finish.y)]
        : null,
      timeLimitMs: goal.timeLimitMs,
    };
  },
  survival: goal => {
    return {
      type: goal.type,
      durationMs: goal.durationMs,
    };
  },
  npc_quest: goal => {
    return {
      type: goal.type,
      questType: goal.questType,
      npcInstanceId: goal.npcInstanceId,
      durationMs: goal.durationMs,
      requiredCount: goal.requiredCount,
      destination: goal.destination
        ? [Math.round(goal.destination.x), Math.round(goal.destination.y)]
        : null,
    };
  },
};
function fingerprintGoal<K extends GoalType>(goal: Goal<GoalMarkerPoint, K>): CanonicalGoalPayload {
  return GOAL_FINGERPRINT_RULES[goal.type](goal);
}
