-- Safe, non-destructive migration for chat_reports and genie_wrong_answer_reports
-- Adds moderation/resolution metadata and message evidence snapshot columns,
-- indexes for admin queries/grouping, and backfills existing rows from chat_messages.

ALTER TABLE chat_reports ADD COLUMN IF NOT EXISTS admin_note varchar(2000);
ALTER TABLE chat_reports ADD COLUMN IF NOT EXISTS resolved_by_id bigint;
ALTER TABLE chat_reports ADD COLUMN IF NOT EXISTS resolved_by varchar(150);
ALTER TABLE chat_reports ADD COLUMN IF NOT EXISTS resolved_at timestamp;
ALTER TABLE chat_reports ADD COLUMN IF NOT EXISTS updated_at timestamp;
ALTER TABLE chat_reports ADD COLUMN IF NOT EXISTS message_content_snapshot text;
ALTER TABLE chat_reports ADD COLUMN IF NOT EXISTS message_author_id bigint;
ALTER TABLE chat_reports ADD COLUMN IF NOT EXISTS message_author_name varchar(150);
ALTER TABLE chat_reports ADD COLUMN IF NOT EXISTS message_created_at timestamp;

ALTER TABLE genie_wrong_answer_reports ADD COLUMN IF NOT EXISTS admin_note varchar(2000);
ALTER TABLE genie_wrong_answer_reports ADD COLUMN IF NOT EXISTS resolved_by_id bigint;
ALTER TABLE genie_wrong_answer_reports ADD COLUMN IF NOT EXISTS resolved_by varchar(150);
ALTER TABLE genie_wrong_answer_reports ADD COLUMN IF NOT EXISTS resolved_at timestamp;
ALTER TABLE genie_wrong_answer_reports ADD COLUMN IF NOT EXISTS updated_at timestamp;
ALTER TABLE genie_wrong_answer_reports ADD COLUMN IF NOT EXISTS message_content_snapshot text;
ALTER TABLE genie_wrong_answer_reports ADD COLUMN IF NOT EXISTS message_author_id bigint;
ALTER TABLE genie_wrong_answer_reports ADD COLUMN IF NOT EXISTS message_author_name varchar(150);
ALTER TABLE genie_wrong_answer_reports ADD COLUMN IF NOT EXISTS message_created_at timestamp;

CREATE INDEX IF NOT EXISTS idx_chat_reports_status_created
    ON chat_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_reports_message_id
    ON chat_reports (message_id);
CREATE INDEX IF NOT EXISTS idx_chat_reports_course_id
    ON chat_reports (course_id);

CREATE INDEX IF NOT EXISTS idx_genie_reports_status_created
    ON genie_wrong_answer_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_genie_reports_message_id
    ON genie_wrong_answer_reports (message_id);
CREATE INDEX IF NOT EXISTS idx_genie_reports_course_id
    ON genie_wrong_answer_reports (course_id);

-- Backfill existing chat_reports from chat_messages + students
UPDATE chat_reports cr
SET
    message_content_snapshot = COALESCE(cr.message_content_snapshot, cm.content),
    message_author_id = COALESCE(cr.message_author_id, cm.sender_id),
    message_author_name = COALESCE(
        cr.message_author_name,
        CASE
            WHEN cm.type = 'BOT' OR cm.sender_id IS NULL THEN 'Genie'
            ELSE COALESCE(NULLIF(BTRIM(s.full_name), ''), 'Student')
        END
    ),
    message_created_at = COALESCE(cr.message_created_at, cm.created_at)
FROM chat_messages cm
LEFT JOIN students s ON s.id = cm.sender_id
WHERE cr.message_id = cm.id
  AND (
      cr.message_content_snapshot IS NULL
      OR cr.message_author_name IS NULL
      OR cr.message_created_at IS NULL
  );

-- Backfill existing genie_wrong_answer_reports from chat_messages + students
UPDATE genie_wrong_answer_reports gr
SET
    message_content_snapshot = COALESCE(gr.message_content_snapshot, cm.content),
    message_author_id = COALESCE(gr.message_author_id, cm.sender_id),
    message_author_name = COALESCE(
        gr.message_author_name,
        CASE
            WHEN cm.type = 'BOT' OR cm.sender_id IS NULL THEN 'Genie'
            ELSE COALESCE(NULLIF(BTRIM(s.full_name), ''), 'Student')
        END
    ),
    message_created_at = COALESCE(gr.message_created_at, cm.created_at)
FROM chat_messages cm
LEFT JOIN students s ON s.id = cm.sender_id
WHERE gr.message_id = cm.id
  AND (
      gr.message_content_snapshot IS NULL
      OR gr.message_author_name IS NULL
      OR gr.message_created_at IS NULL
  );
