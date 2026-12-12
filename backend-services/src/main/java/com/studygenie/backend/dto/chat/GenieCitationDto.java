package com.studygenie.backend.dto.chat;

public record GenieCitationDto(
        Long topicId,
        int chapterNumber,
        String label
) {
}
