package com.studygenie.backend.dto.notification;

import java.util.List;

public record NotificationListDto(
        List<NotificationDto> notifications,
        long unreadCount
) {}
