package com.studygenie.backend.dto.browse;

import com.studygenie.backend.entity.enums.CourseLifecycleAction;

import java.time.LocalDateTime;

public record CourseLifecycleLogDto(
        Long id,
        Long courseId,
        Long actorId,
        String actorRole,
        CourseLifecycleAction action,
        String details,
        LocalDateTime createdAt
) {}
