package com.studygenie.backend.dto.notification;

import com.studygenie.backend.entity.enums.NotificationType;

import java.time.LocalDateTime;

public record NotificationDto(
        Long id,
        NotificationType type,
        Long courseId,
        String courseName,
        String channel,
        Long sourceId,
        Long parentSourceId,
        Long senderId,
        String senderName,
        String preview,
        int unreadCount,
        boolean read,
        boolean available,
        LocalDateTime createdAt,
        LocalDateTime updatedAt
) {}
