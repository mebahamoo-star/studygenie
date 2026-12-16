package com.studygenie.backend.dto.auth;

import java.time.Instant;

public record UserSummary(
        Long id,
        String fullName,
        String email,
        String role,
        String status,
        String avatarUrl,
        Instant avatarUpdatedAt,
        Long universityId,
        String universityName,
        Instant fullNameUpdatedAt,
        String timezone,
        String college,
        Long collegeId,
        String department,
        boolean showInCommunityLists
) {
    public UserSummary {
        role = (role != null && !role.isBlank()) ? role : "STUDENT";
        status = (status != null && !status.isBlank()) ? status : "ACTIVE";
    }

    public UserSummary(Long id, String fullName, String email, String role, String status, String avatarUrl, Instant avatarUpdatedAt, Long universityId, String universityName, Instant fullNameUpdatedAt, String timezone, String college) {
        this(id, fullName, email, role, status, avatarUrl, avatarUpdatedAt, universityId, universityName, fullNameUpdatedAt, timezone, college, null, null, true);
    }

    public UserSummary(Long id, String fullName, String email, String role, String status, String avatarUrl, Instant avatarUpdatedAt, Long universityId, String universityName, Instant fullNameUpdatedAt, String timezone) {
        this(id, fullName, email, role, status, avatarUrl, avatarUpdatedAt, universityId, universityName, fullNameUpdatedAt, timezone, null, null, null, true);
    }

    public UserSummary(Long id, String fullName, String email) {
        this(id, fullName, email, "STUDENT", "ACTIVE", null, null, null, null, null, null);
    }

    public UserSummary(Long id, String fullName, String email, String role) {
        this(id, fullName, email, role, "ACTIVE", null, null, null, null, null, null);
    }

    public UserSummary(Long id, String fullName, String email, String role, String status) {
        this(id, fullName, email, role, status, null, null, null, null, null, null);
    }

    public UserSummary(Long id, String fullName, String email, String role, String status, String avatarUrl) {
        this(id, fullName, email, role, status, avatarUrl, null, null, null, null, null);
    }

    public UserSummary(Long id, String fullName, String email, String role, String status, String avatarUrl, Instant avatarUpdatedAt) {
        this(id, fullName, email, role, status, avatarUrl, avatarUpdatedAt, null, null, null, null);
    }

    public UserSummary(Long id, String fullName, String email, String role, String status, String avatarUrl, Instant avatarUpdatedAt, Long universityId, String universityName) {
        this(id, fullName, email, role, status, avatarUrl, avatarUpdatedAt, universityId, universityName, null, null);
    }

    public UserSummary(Long id, String fullName, String email, String role, String status, String avatarUrl, Instant avatarUpdatedAt, Long universityId, String universityName, Instant fullNameUpdatedAt) {
        this(id, fullName, email, role, status, avatarUrl, avatarUpdatedAt, universityId, universityName, fullNameUpdatedAt, null);
    }
}
