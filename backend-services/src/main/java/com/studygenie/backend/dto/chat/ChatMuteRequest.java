package com.studygenie.backend.dto.chat;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record ChatMuteRequest(
        @NotNull(message = "studentId is required")
        Long studentId,
        @Size(max = 500)
        String reason,
        @Min(value = 1, message = "durationMinutes must be at least 1")
        Integer durationMinutes
) {
}
