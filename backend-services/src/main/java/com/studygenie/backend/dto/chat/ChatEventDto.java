package com.studygenie.backend.dto.chat;

public record ChatEventDto(
        String eventType,
        ChatMessageDto message,
        Long messageId,
        Long parentId,
        Long targetStudentId,
        Boolean pinned,
        Boolean isAnswer
) {
}
