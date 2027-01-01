-- Safe, non-destructive migration for student profile photos on Supabase PostgreSQL
-- Table: students
-- Existing rows retain NULL and continue rendering the initial-letter avatar.

ALTER TABLE students ADD COLUMN IF NOT EXISTS avatar_url text;
ALTER TABLE students ADD COLUMN IF NOT EXISTS avatar_path text;
ALTER TABLE students ADD COLUMN IF NOT EXISTS avatar_updated_at timestamptz;
