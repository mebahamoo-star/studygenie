package com.studygenie.backend.dto.chat;

public record TopHelperDto(
        Long studentId,
        String displayName,
        String avatarUrl,
        long acceptedAnswers
) {
}
