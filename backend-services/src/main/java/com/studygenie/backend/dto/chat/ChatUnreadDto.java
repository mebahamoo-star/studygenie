package com.studygenie.backend.dto.chat;

public record ChatUnreadDto(
        Long courseId,
        long unreadCount
) {
}
