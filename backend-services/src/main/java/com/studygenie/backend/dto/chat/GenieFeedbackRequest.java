package com.studygenie.backend.dto.chat;

import jakarta.validation.constraints.NotNull;

public record GenieFeedbackRequest(
        @NotNull(message = "helpful is required")
        Boolean helpful
) {
}
