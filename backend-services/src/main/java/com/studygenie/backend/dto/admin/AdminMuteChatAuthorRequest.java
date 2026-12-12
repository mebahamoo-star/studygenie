package com.studygenie.backend.dto.admin;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;

public record AdminMuteChatAuthorRequest(
        @Min(1)
        @Max(525600)
        Integer durationMinutes,

        @Size(max = 500)
        String reason
) {
}
