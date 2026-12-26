-- Post-exam inline check-in state and exam-scoped feedback upsert support.
-- Card state (ANSWERED / DISMISSED) lives strictly in post_exam_checkins; no dismissal rows in exam_feedbacks.
-- Answers stay in exam_feedbacks, unique per (user_id, exam_id) when exam_id is present.

CREATE TABLE IF NOT EXISTS post_exam_checkins (
    id             BIGSERIAL    PRIMARY KEY,
    user_id        BIGINT       NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    exam_id        BIGINT       NULL REFERENCES exams(id) ON DELETE CASCADE,
    enrollment_key VARCHAR(255) NULL,
    status         VARCHAR(20)  NOT NULL
        CHECK (status IN ('ANSWERED', 'DISMISSED')),
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_post_exam_checkins_target CHECK (exam_id IS NOT NULL OR enrollment_key IS NOT NULL),
    CONSTRAINT uq_post_exam_checkins_user_exam UNIQUE (user_id, exam_id)
);

CREATE INDEX IF NOT EXISTS idx_post_exam_checkins_user
    ON post_exam_checkins (user_id);

CREATE INDEX IF NOT EXISTS idx_post_exam_checkins_exam
    ON post_exam_checkins (exam_id)
    WHERE exam_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_post_exam_checkins_user_enrollment_key
    ON post_exam_checkins (user_id, enrollment_key)
    WHERE exam_id IS NULL AND enrollment_key IS NOT NULL;

-- Ensure exam_feedbacks supports exam-scoped upserts and exams without a linked catalog course.
-- Explicit ALTER is required because Hibernate ddl-auto=update will not drop an existing NOT NULL constraint.
ALTER TABLE exam_feedbacks
    ADD COLUMN IF NOT EXISTS exam_id BIGINT;

ALTER TABLE exam_feedbacks
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE exam_feedbacks
    ALTER COLUMN course_id DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_exam_feedbacks_user_exam
    ON exam_feedbacks (user_id, exam_id)
    WHERE exam_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_exam_feedback_course_id
    ON exam_feedbacks (course_id);

CREATE INDEX IF NOT EXISTS idx_exam_feedback_enrollment_key
    ON exam_feedbacks (enrollment_key);
