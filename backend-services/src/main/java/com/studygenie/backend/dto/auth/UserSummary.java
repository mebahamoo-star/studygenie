package com.studygenie.backend.dto.auth;

import java.time.Instant;

public record UserSummary(
        Long id,
        String fullName,
        String email,
        String role,
        String status,
        String avatarUrl,
        Instant avatarUpdatedAt
) {
    public UserSummary {
        role = (role != null && !role.isBlank()) ? role : "STUDENT";
        status = (status != null && !status.isBlank()) ? status : "ACTIVE";
    }

    public UserSummary(Long id, String fullName, String email) {
        this(id, fullName, email, "STUDENT", "ACTIVE", null, null);
    }

    public UserSummary(Long id, String fullName, String email, String role) {
        this(id, fullName, email, role, "ACTIVE", null, null);
    }

    public UserSummary(Long id, String fullName, String email, String role, String status) {
        this(id, fullName, email, role, status, null, null);
    }

    public UserSummary(Long id, String fullName, String email, String role, String status, String avatarUrl) {
        this(id, fullName, email, role, status, avatarUrl, null);
    }
}
