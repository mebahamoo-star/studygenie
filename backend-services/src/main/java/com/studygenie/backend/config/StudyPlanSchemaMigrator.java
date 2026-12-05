package com.studygenie.backend.config;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.sql.Connection;
import java.util.List;

/**
 * Safely migrates legacy single-plan-per-course constraints on {@code study_plans}
 * to per-exam plans ({@code student_id, course_id, exam_type}) while preserving existing rows.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class StudyPlanSchemaMigrator {

    private final DataSource dataSource;
    private final JdbcTemplate jdbcTemplate;

    @EventListener(ApplicationReadyEvent.class)
    public void migrateStudyPlanConstraints() {
        try (Connection conn = dataSource.getConnection()) {
            String product = conn.getMetaData().getDatabaseProductName();
            if (product == null || !product.toLowerCase().contains("postgres")) {
                return;
            }

            jdbcTemplate.execute(
                    "UPDATE study_plans SET exam_type = 'FINAL' WHERE exam_type IS NULL OR TRIM(exam_type) = ''"
            );

            List<String> legacyConstraints = jdbcTemplate.queryForList(
                    """
                    SELECT c.conname
                    FROM pg_constraint c
                    JOIN pg_class t ON c.conrelid = t.oid
                    WHERE t.relname = 'study_plans'
                      AND c.contype = 'u'
                      AND array_length(c.conkey, 1) = 2
                      AND NOT EXISTS (
                          SELECT 1
                          FROM pg_attribute a
                          WHERE a.attrelid = t.oid
                            AND a.attnum = ANY(c.conkey)
                            AND a.attname = 'exam_type'
                      )
                    """,
                    String.class
            );

            for (String conName : legacyConstraints) {
                if (conName != null && conName.matches("[A-Za-z0-9_]+")) {
                    jdbcTemplate.execute("ALTER TABLE study_plans DROP CONSTRAINT IF EXISTS " + conName);
                    log.info("Dropped legacy study_plans unique constraint: {}", conName);
                }
            }
        } catch (Exception e) {
            log.warn("Non-fatal study_plans schema migration warning: {}", e.getMessage());
        }
    }
}
