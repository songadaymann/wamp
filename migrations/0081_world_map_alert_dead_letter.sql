-- Dead-letter timestamp for permanent 4xx (non-429) world map alert delivery failures (F335).
ALTER TABLE world_map_health_alerts ADD COLUMN failed_at TEXT;
