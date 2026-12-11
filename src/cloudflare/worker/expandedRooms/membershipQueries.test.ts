import { describe, expect, it } from 'vitest';
import { NOW, fixture } from '../activity/testDatabase';
import { loadPublishedCourseMembershipsInBounds } from '../courses/store';
import {
  loadPublishedExpandedRoomMembershipsForRoomIds,
  loadPublishedExpandedRoomMembershipsInBounds,
} from './store';

function captureSqlAndExplain(f: ReturnType<typeof fixture>) {
  const queries: Array<{ sql: string; bindings: unknown[] }> = [];
  const originalPrepare = f.env.DB.prepare.bind(f.env.DB);
  f.env.DB.prepare = ((sql: string) => {
    const stmt = originalPrepare(sql);
    const origBind = stmt.bind.bind(stmt);
    stmt.bind = ((...vals: unknown[]) => {
      queries.push({ sql, bindings: vals });
      return origBind(...vals);
    }) as typeof stmt.bind;
    return stmt;
  }) as typeof f.env.DB.prepare;

  return {
    queries,
    restore() {
      f.env.DB.prepare = originalPrepare;
    },
    assertNoFullScansOrRawJson() {
      expect(queries.length).toBeGreaterThan(0);
      for (const { sql, bindings } of queries) {
        // Must project fields via json_extract, not transfer entire published_json blobs.
        expect(sql).not.toMatch(/,\s*(?:rooms|course)\.published_json\b/i);
        const planRows = f.sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(
          ...(bindings as Array<string | number | null>),
        ) as Array<{ detail: string }>;
        const planText = planRows.map((row) => row.detail).join('\n');
        expect(planText).not.toMatch(/\bSCAN expanded_room_cells\b/);
        expect(planText).not.toMatch(/\bSCAN course_room_refs\b/);
      }
    },
  };
}

describe('expanded room and course membership query optimization (F338)', () => {
  it('avoids full table scans and raw published_json reads while preserving gameplay settings parity', async () => {
    const f = fixture();
    for (const [id, x, y] of [['1,0', 1, 0], ['5,5', 5, 5], ['6,5', 6, 5]] as const) {
      f.sqlite.prepare(`
        INSERT INTO rooms (id, x, y, draft_json, published_json, published_title, claimer_user_id)
        VALUES (?, ?, ?, '{}', '{}', 'Room', 'p1')
      `).run(id, x, y);
    }
    const nativePublishedJson = JSON.stringify({
      goal: { type: 'reach_exit', exit: { x: 400, y: 200 } },
      pitsAreDeadly: true,
      playerHearts: 3,
    });
    f.sqlite.prepare(`
      INSERT INTO expanded_rooms (
        id, owner_user_id, owner_display_name, source_type, anchor_room_id, anchor_x, anchor_y,
        draft_title, draft_json, draft_version, published_title, published_json, published_version,
        published_at, created_at, updated_at
      ) VALUES ('er-1', 'p1', 'Player 1', 'native_expanded_room', '0,0', 0, 0, 'Twin', ?, 1, 'Twin', ?, 1, ?, ?, ?)
    `).run(nativePublishedJson, nativePublishedJson, NOW, NOW, NOW);
    f.sqlite.prepare(`
      INSERT INTO expanded_room_versions (expanded_room_id, version, snapshot_json, created_at)
      VALUES ('er-1', 1, ?, ?)
    `).run(nativePublishedJson, NOW);
    f.sqlite.prepare(`
      INSERT INTO expanded_room_cells (
        expanded_room_id, expanded_room_version, cell_order, room_id, room_x, room_y, room_version, room_title, protected_minted
      ) VALUES
        ('er-1', 1, 0, '0,0', 0, 0, 1, 'Cell A', 0),
        ('er-1', 1, 1, '1,0', 1, 0, 1, 'Cell B', 0)
    `).run();

    const coursePublishedJson = JSON.stringify({
      id: 'course-1',
      version: 1,
      title: 'Legacy Run',
      roomRefs: [
        { roomId: '5,5', coordinates: { x: 5, y: 5 }, roomVersion: 1, roomTitle: 'C1' },
        { roomId: '6,5', coordinates: { x: 6, y: 5 }, roomVersion: 1, roomTitle: 'C2' },
      ],
      goal: { type: 'collect_target', requiredCount: 3 },
      pitsAreDeadly: false,
      playerHearts: 2,
      spawnPoint: null,
      createdAt: NOW,
      updatedAt: NOW,
      publishedAt: NOW,
    });
    f.sqlite.prepare(`
      INSERT INTO courses (
        id, owner_user_id, owner_display_name, draft_title, draft_json, draft_version,
        published_title, published_json, published_version, published_at, created_at, updated_at
      ) VALUES ('course-1', 'p1', 'Player 1', 'Legacy Run', ?, 1, 'Legacy Run', ?, 1, ?, ?, ?)
    `).run(coursePublishedJson, coursePublishedJson, NOW, NOW, NOW);
    f.sqlite.prepare(`
      INSERT INTO course_versions (course_id, version, snapshot_json, created_at, published_by_user_id)
      VALUES ('course-1', 1, ?, ?, 'p1')
    `).run(coursePublishedJson, NOW);
    f.sqlite.prepare(`
      INSERT INTO course_room_refs (course_id, course_version, room_order, room_id, room_x, room_y, room_version)
      VALUES
        ('course-1', 1, 0, '5,5', 5, 5, 1),
        ('course-1', 1, 1, '6,5', 6, 5, 1)
    `).run();

    const spy = captureSqlAndExplain(f);
    try {
      const inBounds = await loadPublishedExpandedRoomMembershipsInBounds(f.env, -1, 7, -1, 7);
      const byIds = await loadPublishedExpandedRoomMembershipsForRoomIds(f.env, ['0,0', '5,5']);
      const courses = await loadPublishedCourseMembershipsInBounds(f.env, 4, 7, 4, 7);

      expect(inBounds.find((m) => m.roomId === '0,0')).toMatchObject({
        expandedRoomId: 'er-1',
        goalType: 'reach_exit',
        pitsAreDeadly: true,
        playerHearts: 3,
        cellCount: 2,
      });
      expect(inBounds.find((m) => m.roomId === '5,5')).toMatchObject({
        legacyCourseId: 'course-1',
        goalType: 'collect_target',
        playerHearts: 2,
        cellCount: 2,
      });
      expect(inBounds.find((m) => m.roomId === '5,5')?.pitsAreDeadly).toBeUndefined();

      expect(byIds.map((m) => [m.roomId, m.goalType, m.cellCount, m.pitsAreDeadly ?? false, m.playerHearts ?? 1])).toEqual([
        ['0,0', 'reach_exit', 2, true, 3],
        ['5,5', 'collect_target', 2, false, 2],
      ]);
      expect(courses).toEqual([
        {
          roomId: '5,5',
          courseId: 'course-1',
          courseTitle: 'Legacy Run',
          goalType: 'collect_target',
          playerHearts: 2,
          roomCount: 2,
        },
        {
          roomId: '6,5',
          courseId: 'course-1',
          courseTitle: 'Legacy Run',
          goalType: 'collect_target',
          playerHearts: 2,
          roomCount: 2,
        },
      ]);

      spy.assertNoFullScansOrRawJson();
    } finally {
      spy.restore();
    }
  });
});
