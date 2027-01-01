package com.studygenie.backend.dto.chat;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record ChatReportRequest(
        @NotBlank(message = "Reason is required")
        @Size(max = 100)
        String reason,
        @Size(max = 1000)
        String details
) {
}
