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
 * Ensures chat_messages.sender_id is nullable so BOT (@Genie) messages can be persisted
 * without requiring a synthetic Student row.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class ChatSchemaMigrator {

    private final DataSource dataSource;
    private final JdbcTemplate jdbcTemplate;

    @EventListener(ApplicationReadyEvent.class)
    public void ensureNullableBotSenderId() {
        try (Connection conn = dataSource.getConnection()) {
            String product = conn.getMetaData().getDatabaseProductName();
            if (product == null) {
                return;
            }
            String lower = product.toLowerCase();
            if (lower.contains("postgres")) {
                jdbcTemplate.execute("ALTER TABLE chat_messages ALTER COLUMN sender_id DROP NOT NULL");
            } else if (lower.contains("h2")) {
                jdbcTemplate.execute("ALTER TABLE chat_messages ALTER COLUMN sender_id SET NULL");
            }
        } catch (Exception e) {
            log.debug("Non-fatal chat_messages schema migration note: {}", e.getMessage());
        }
    }
}
