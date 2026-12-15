-- 006_item_video.sql: a story that came from a video link (lib/video.js) keeps what the platform
-- reported about the video: which platform, its id and address, the creator, its length, its
-- counts and when they were read, its hashtags and chapters, and whether the person asked for
-- its cover frame on the graphics (and the stored file when they did).
--
-- Numbered 006 because two open branches already carry a 004 and a 005. Files are applied in
-- name order on every start and every statement is idempotent, so the gap is harmless.

alter table culture_items add column if not exists video jsonb;
