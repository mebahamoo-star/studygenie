package com.studygenie.backend.dto.chat;

import java.time.LocalDateTime;
import java.util.List;

public record ChatPageDto(
        List<ChatMessageDto> messages,
        int page,
        int size,
        long totalElements,
        int totalPages,
        boolean hasNext,
        boolean canModerate,
        boolean isMuted,
        LocalDateTime mutedUntil,
        int genieDailyLimit,
        long genieRemainingToday
) {
}
