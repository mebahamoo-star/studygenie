package com.studygenie.backend.dto.browse;

import com.studygenie.backend.entity.enums.CourseMemberRole;

import java.time.LocalDateTime;

public record CourseMemberDto(
        Long studentId,
        String fullName,
        String avatarUrl,
        CourseMemberRole role,
        LocalDateTime joinedAt
) {}
