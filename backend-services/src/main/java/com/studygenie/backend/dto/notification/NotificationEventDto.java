package com.studygenie.backend.dto.notification;

public record NotificationEventDto(
        String eventType,
        NotificationDto notification,
        long unreadCount
) {}
