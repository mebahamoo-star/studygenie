package com.studygenie.backend.config;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.sql.Connection;

/**
 * Safely migrates {@code exams} to enforce uniqueness per (student_id, course_name, exam_type)
 * while preserving all existing exams of distinct types (Midterm, First, Second, Final, etc.).
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class ExamSchemaMigrator {

    private final DataSource dataSource;
    private final JdbcTemplate jdbcTemplate;

    @EventListener(ApplicationReadyEvent.class)
    public void migrateExamUniqueness() {
        try (Connection conn = dataSource.getConnection()) {
            String product = conn.getMetaData().getDatabaseProductName();
            if (product == null || !product.toLowerCase().contains("postgres")) {
                return;
            }

            // Normalize whitespace before deduplicating exact (student, course, type) collisions
            jdbcTemplate.execute(
                    "UPDATE exams SET course_name = TRIM(course_name), exam_type = TRIM(exam_type) " +
                    "WHERE course_name <> TRIM(course_name) OR exam_type <> TRIM(exam_type)"
            );

            // Safely remove only exact duplicate (student_id, lower(course_name), lower(exam_type)) rows,
            // keeping the newest id and preserving all distinct exam types for the same course.
            int removed = jdbcTemplate.update(
                    """
                    DELETE FROM exams e
                    USING exams dup
                    WHERE e.student_id = dup.student_id
                      AND LOWER(TRIM(e.course_name)) = LOWER(TRIM(dup.course_name))
                      AND LOWER(TRIM(e.exam_type)) = LOWER(TRIM(dup.exam_type))
                      AND e.id < dup.id
                    """
            );
            if (removed > 0) {
                log.info("Deduplicated {} exact duplicate exam row(s) before applying unique index.", removed);
            }

            jdbcTemplate.execute(
                    "CREATE UNIQUE INDEX IF NOT EXISTS uk_exams_student_course_type_ci " +
                    "ON exams (student_id, LOWER(TRIM(course_name)), LOWER(TRIM(exam_type)))"
            );
        } catch (Exception e) {
            log.warn("Non-fatal exams schema migration warning: {}", e.getMessage());
        }
    }
}
