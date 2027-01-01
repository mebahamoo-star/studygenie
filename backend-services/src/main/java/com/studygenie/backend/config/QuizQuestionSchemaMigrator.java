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
 * Ensures the PostgreSQL {@code quiz_questions_type_check} constraint includes
 * all values in {@link com.studygenie.backend.entity.enums.QuestionType}
 * (MCQ, TRUE_FALSE, SHORT_ANSWER).
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class QuizQuestionSchemaMigrator {

    private final DataSource dataSource;
    private final JdbcTemplate jdbcTemplate;

    @EventListener(ApplicationReadyEvent.class)
    public void migrateQuizQuestionTypeConstraint() {
        try (Connection conn = dataSource.getConnection()) {
            String product = conn.getMetaData().getDatabaseProductName();
            if (product == null || !product.toLowerCase().contains("postgres")) {
                return;
            }

            jdbcTemplate.execute("ALTER TABLE quiz_questions DROP CONSTRAINT IF EXISTS quiz_questions_type_check");
            jdbcTemplate.execute(
                    "ALTER TABLE quiz_questions ADD CONSTRAINT quiz_questions_type_check " +
                    "CHECK (type IN ('MCQ', 'TRUE_FALSE', 'SHORT_ANSWER'))"
            );
            log.info("Verified quiz_questions_type_check constraint includes MCQ, TRUE_FALSE, SHORT_ANSWER");
        } catch (Exception e) {
            log.warn("Non-fatal quiz_questions schema migration warning: {}", e.getMessage());
        }
    }
}
