package com.studygenie.backend.dto.browse;

import com.studygenie.backend.entity.enums.CourseChatStatus;

import java.time.LocalDateTime;

public record CourseChatDto(
        Long id,
        Long courseId,
        String semesterLabel,
        CourseChatStatus status,
        LocalDateTime createdAt,
        LocalDateTime archivedAt
) {}
