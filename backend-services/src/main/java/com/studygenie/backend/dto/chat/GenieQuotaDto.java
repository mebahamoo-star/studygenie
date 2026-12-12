package com.studygenie.backend.dto.chat;

public record GenieQuotaDto(
        long dailyUsed,
        int dailyLimit,
        long remainingToday
) {
}
