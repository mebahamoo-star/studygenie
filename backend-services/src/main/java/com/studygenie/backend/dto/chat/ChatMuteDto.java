package com.studygenie.backend.dto.chat;

import java.time.LocalDateTime;

public record ChatMuteDto(
        Long id,
        Long courseId,
        Long studentId,
        String studentName,
        String mutedByName,
        String reason,
        LocalDateTime mutedUntil,
        LocalDateTime createdAt
) {
}
