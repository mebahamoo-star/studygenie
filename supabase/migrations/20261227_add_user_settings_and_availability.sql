-- Safe, additive migration for user_settings and user_availability_blocks.
-- Only persists fields with active consumers (Pomodoro, language/region, weekly availability).
-- Existing student fields (full_name, avatar_*, timezone, show_in_community_lists) remain on students.
-- browserNotifications stays local per-device and is intentionally excluded from user_settings.

CREATE TABLE IF NOT EXISTS user_settings (
    student_id                     BIGINT      PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
    pomodoro_focus_minutes         INTEGER     NOT NULL DEFAULT 25
        CHECK (pomodoro_focus_minutes BETWEEN 1 AND 120),
    pomodoro_short_break_minutes   INTEGER     NOT NULL DEFAULT 5
        CHECK (pomodoro_short_break_minutes BETWEEN 1 AND 30),
    pomodoro_long_break_minutes    INTEGER     NOT NULL DEFAULT 15
        CHECK (pomodoro_long_break_minutes BETWEEN 5 AND 60),
    pomodoro_sessions_before_long  INTEGER     NOT NULL DEFAULT 4
        CHECK (pomodoro_sessions_before_long BETWEEN 2 AND 8),
    pomodoro_auto_start_breaks     BOOLEAN     NOT NULL DEFAULT FALSE,
    pomodoro_auto_start_next_focus BOOLEAN     NOT NULL DEFAULT FALSE,
    pomodoro_sound_enabled         BOOLEAN     NOT NULL DEFAULT TRUE,
    pomodoro_sound_volume          INTEGER     NOT NULL DEFAULT 70
        CHECK (pomodoro_sound_volume BETWEEN 0 AND 100),
    language                       VARCHAR(8)  NOT NULL DEFAULT 'en'
        CHECK (language IN ('en', 'ar')),
    time_format                    VARCHAR(8)  NOT NULL DEFAULT '12h'
        CHECK (time_format IN ('12h', '24h')),
    first_day_of_week              VARCHAR(16) NOT NULL DEFAULT 'SUNDAY'
        CHECK (first_day_of_week IN ('SUNDAY', 'SATURDAY', 'MONDAY')),
    updated_at                     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_availability_blocks (
    id          BIGSERIAL   PRIMARY KEY,
    student_id  BIGINT      NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    day_of_week VARCHAR(16) NOT NULL
        CHECK (day_of_week IN ('MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY')),
    start_time  VARCHAR(5)  NOT NULL
        CHECK (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    end_time    VARCHAR(5)  NOT NULL
        CHECK (end_time ~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$'),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_user_availability_time_order CHECK (start_time < end_time),
    CONSTRAINT uq_user_availability_slot UNIQUE (student_id, day_of_week, start_time, end_time)
);

CREATE INDEX IF NOT EXISTS idx_user_availability_student
    ON user_availability_blocks (student_id);
