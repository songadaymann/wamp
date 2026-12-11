import type { RoomSnapshot } from '../../../persistence/roomModel';
import type { RoomSnapshotQueryReference } from '../../../persistence/worldModel';
import type { D1PreparedStatement, Env } from '../core/types';

export type CurrentPreviewReference = Extract<RoomSnapshotQueryReference, { kind: 'current_preview' }>;

export interface SplitCurrentPreviewStatements {
  publishedReferences: CurrentPreviewReference[];
  unpublishedReferences: CurrentPreviewReference[];
  publishedStatements: D1PreparedStatement[];
  unpublishedStatements: D1PreparedStatement[];
}

function chunkArray<T>(values: T[], chunkSize: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += chunkSize) {
    chunks.push(values.slice(index, index + chunkSize));
  }
  return chunks;
}

/**
 * Splits current-preview snapshot lookups by state so published batches never
 * transfer `draft_json` over D1 (F346 Level A).
 */
export function buildSplitCurrentPreviewStatements(
  env: Env,
  currentReferences: CurrentPreviewReference[],
): SplitCurrentPreviewStatements {
  const publishedReferences: CurrentPreviewReference[] = [];
  const unpublishedReferences: CurrentPreviewReference[] = [];
  for (const reference of currentReferences) {
    if (reference.state === 'claimed_unpublished') {
      unpublishedReferences.push(reference);
    } else {
      publishedReferences.push(reference);
    }
  }

  const publishedRoomIds = Array.from(new Set(publishedReferences.map((ref) => ref.roomId)));
  const unpublishedRoomIds = Array.from(new Set(unpublishedReferences.map((ref) => ref.roomId)));

  const publishedStatements = chunkArray(publishedRoomIds, 60).map((chunk) => env.DB.prepare(
    `SELECT id, x, y, published_json FROM rooms WHERE id IN (${chunk.map(() => '?').join(', ')})`,
  ).bind(...chunk));

  const unpublishedStatements = chunkArray(unpublishedRoomIds, 60).map((chunk) => env.DB.prepare(
    `SELECT id, x, y, draft_json, (published_json IS NOT NULL) AS has_published FROM rooms WHERE id IN (${chunk.map(() => '?').join(', ')})`,
  ).bind(...chunk));

  return {
    publishedReferences,
    unpublishedReferences,
    publishedStatements,
    unpublishedStatements,
  };
}

export function resolveSplitCurrentPreviewSnapshots(options: {
  split: SplitCurrentPreviewStatements;
  publishedResults: Array<{ results?: Record<string, unknown>[] } | undefined>;
  unpublishedResults: Array<{ results?: Record<string, unknown>[] } | undefined>;
  parseStoredSnapshot: (raw: string, label: string) => RoomSnapshot;
  snapshotReferenceKey: (reference: RoomSnapshotQueryReference) => string;
  snapshotsByKey: Map<string, RoomSnapshot>;
}): void {
  const {
    split,
    publishedResults,
    unpublishedResults,
    parseStoredSnapshot,
    snapshotReferenceKey,
    snapshotsByKey,
  } = options;

  const publishedByRoomId = new Map<string, Record<string, unknown>>();
  for (const result of publishedResults) {
    for (const row of result?.results ?? []) {
      publishedByRoomId.set(String(row.id), row);
    }
  }
  const unpublishedByRoomId = new Map<string, Record<string, unknown>>();
  for (const result of unpublishedResults) {
    for (const row of result?.results ?? []) {
      unpublishedByRoomId.set(String(row.id), row);
    }
  }

  for (const reference of split.publishedReferences) {
    const row = publishedByRoomId.get(reference.roomId);
    if (!row || typeof row.published_json !== 'string') continue;
    const snapshot = parseStoredSnapshot(row.published_json, 'current preview room');
    if (reference.coordinates && (
      snapshot.coordinates.x !== reference.coordinates.x || snapshot.coordinates.y !== reference.coordinates.y
    )) continue;
    if (reference.updatedAt && snapshot.updatedAt !== reference.updatedAt) continue;
    snapshotsByKey.set(snapshotReferenceKey(reference), snapshot);
  }

  for (const reference of split.unpublishedReferences) {
    const row = unpublishedByRoomId.get(reference.roomId);
    if (!row) continue;
    if (row.has_published === 1 || row.has_published === true) continue;
    if (typeof row.draft_json !== 'string') continue;
    const snapshot = parseStoredSnapshot(row.draft_json, 'current preview room');
    if (reference.coordinates && (
      snapshot.coordinates.x !== reference.coordinates.x || snapshot.coordinates.y !== reference.coordinates.y
    )) continue;
    if (reference.updatedAt && snapshot.updatedAt !== reference.updatedAt) continue;
    snapshotsByKey.set(snapshotReferenceKey(reference), snapshot);
  }
}
