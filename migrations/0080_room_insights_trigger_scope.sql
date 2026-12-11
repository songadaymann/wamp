-- Scope room_insights AFTER UPDATE triggers to insight-relevant columns (F343) so
-- unrelated updates (e.g., user_display_name renames) produce zero trigger writes.

DROP TRIGGER IF EXISTS room_insights_expanded_room_update;
CREATE TRIGGER room_insights_expanded_room_update
AFTER UPDATE OF attempt_id, expanded_room_id, expanded_room_version, user_id, finished_at, result, elapsed_ms, deaths, verification_status, insight_deaths_json, insight_play_ms
ON expanded_room_runs BEGIN
  DELETE FROM room_insight_attempts WHERE attempt_key = 'expanded:' || NEW.attempt_id;
  DELETE FROM room_insight_attempts WHERE attempt_key = 'course:' || NEW.attempt_id;
  INSERT OR REPLACE INTO room_insight_attempts (attempt_key, target_key, version_key, player_key, user_id, guest_user_id, result, elapsed_ms, deaths, finished_at, death_positions_json)
  SELECT 'expanded:' || r.attempt_id, 'expanded_room:' || r.expanded_room_id, r.expanded_room_version, 'u:' || r.user_id, r.user_id, NULL, r.result, COALESCE(r.insight_play_ms,r.elapsed_ms), MAX(0, r.deaths), r.finished_at, r.insight_deaths_json FROM expanded_room_runs r WHERE r.finished_at IS NOT NULL AND COALESCE(r.insight_play_ms,r.elapsed_ms) > 0 AND (r.result IN ('failed','abandoned') OR (r.result = 'completed' AND COALESCE(r.verification_status,'not_required') IN ('passed','not_required')))  AND r.attempt_id = NEW.attempt_id;
END;

DROP TRIGGER IF EXISTS room_insights_room_update;
CREATE TRIGGER room_insights_room_update
AFTER UPDATE OF attempt_id, room_id, room_version, user_id, finished_at, result, elapsed_ms, deaths, verification_status, insight_deaths_json, insight_play_ms
ON room_runs BEGIN
  DELETE FROM room_insight_attempts WHERE attempt_key = 'room:' || NEW.attempt_id;
  INSERT OR REPLACE INTO room_insight_attempts (attempt_key, target_key, version_key, player_key, user_id, guest_user_id, result, elapsed_ms, deaths, finished_at, death_positions_json)
  SELECT 'room:' || r.attempt_id, 'room:' || r.room_id, r.room_version, 'u:' || r.user_id, r.user_id, NULL, r.result, COALESCE(r.insight_play_ms,r.elapsed_ms), MAX(0, r.deaths), r.finished_at, r.insight_deaths_json FROM room_runs r WHERE r.finished_at IS NOT NULL AND COALESCE(r.insight_play_ms,r.elapsed_ms) > 0 AND (r.result IN ('failed','abandoned') OR (r.result = 'completed' AND COALESCE(r.verification_status,'not_required') IN ('passed','not_required')))  AND r.attempt_id = NEW.attempt_id;
END;

DROP TRIGGER IF EXISTS room_insights_course_update;
CREATE TRIGGER room_insights_course_update
AFTER UPDATE OF attempt_id, course_id, course_version, user_id, finished_at, result, elapsed_ms, deaths, verification_status, insight_deaths_json, insight_play_ms
ON course_runs BEGIN
  DELETE FROM room_insight_attempts WHERE attempt_key = 'course:' || NEW.attempt_id;
  INSERT OR REPLACE INTO room_insight_attempts (attempt_key, target_key, version_key, player_key, user_id, guest_user_id, result, elapsed_ms, deaths, finished_at, death_positions_json)
  SELECT 'course:' || r.attempt_id, 'expanded_room:' || COALESCE((SELECT id FROM expanded_rooms WHERE legacy_course_id = r.course_id), 'course:' || r.course_id), r.course_version, 'u:' || r.user_id, r.user_id, NULL, r.result, COALESCE(r.insight_play_ms,r.elapsed_ms), MAX(0, r.deaths), r.finished_at, r.insight_deaths_json FROM course_runs r WHERE r.finished_at IS NOT NULL AND COALESCE(r.insight_play_ms,r.elapsed_ms) > 0 AND (r.result IN ('failed','abandoned') OR (r.result = 'completed' AND COALESCE(r.verification_status,'not_required') IN ('passed','not_required'))) AND NOT EXISTS (SELECT 1 FROM expanded_room_runs e WHERE e.attempt_id = r.attempt_id) AND r.attempt_id = NEW.attempt_id;
END;

-- Omit claimed_user_id here so room_insights_guest_claim handles guest claims once without double-firing.
DROP TRIGGER IF EXISTS room_insights_guest_update;
CREATE TRIGGER room_insights_guest_update
AFTER UPDATE OF attempt_id, content_type, content_id, content_version, guest_user_id, result, verification_status, finished_at, metrics_json, insight_deaths_json
ON guest_run_attempts BEGIN
  DELETE FROM room_insight_attempts WHERE attempt_key = 'guest:' || NEW.attempt_id;
  INSERT OR REPLACE INTO room_insight_attempts (attempt_key, target_key, version_key, player_key, user_id, guest_user_id, result, elapsed_ms, deaths, finished_at, death_positions_json)
  SELECT 'guest:' || r.attempt_id, CASE r.content_type WHEN 'room' THEN 'room:' || r.content_id WHEN 'expanded_room' THEN 'expanded_room:' || r.content_id ELSE 'expanded_room:' || COALESCE((SELECT id FROM expanded_rooms WHERE legacy_course_id = r.content_id), 'course:' || r.content_id) END, r.content_version, CASE WHEN r.claimed_user_id IS NOT NULL THEN 'u:' || r.claimed_user_id ELSE 'g:' || r.guest_user_id END, r.claimed_user_id, r.guest_user_id, r.result, json_extract(r.metrics_json, '$.elapsedMs'), MAX(0, json_extract(r.metrics_json, '$.deaths')), r.finished_at, r.insight_deaths_json FROM guest_run_attempts r WHERE r.finished_at IS NOT NULL AND json_extract(r.metrics_json, '$.elapsedMs') > 0 AND (r.result IN ('failed','abandoned') OR (r.result = 'completed' AND r.verification_status = 'passed'))  AND r.attempt_id = NEW.attempt_id;
END;
