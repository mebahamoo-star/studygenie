package com.studygenie.backend.dto.settings;

public record ProfileSummaryDto(
        String displayName,
        String email,
        String avatarUrl,
        Long universityId,
        String universityName,
        Long collegeId,
        String collegeName,
        String department
) {}
