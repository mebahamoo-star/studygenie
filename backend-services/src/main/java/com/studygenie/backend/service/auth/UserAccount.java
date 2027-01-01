package com.studygenie.backend.service.auth;

import com.studygenie.backend.entity.enums.AccountStatus;
import com.studygenie.backend.entity.enums.Role;

import java.time.Instant;

public record UserAccount(
        Long id,
        String fullName,
        String email,
        String passwordHash,
        Instant createdAt,
        Role role,
        AccountStatus status,
        String avatarUrl,
        String avatarPath,
        Instant avatarUpdatedAt,
        boolean emailVerified,
        Long universityId,
        String universityName,
        Instant fullNameUpdatedAt,
        String timezone,
        String college,
        Long collegeId,
        String department,
        boolean showInCommunityLists
) {
    public UserAccount {
        role = role != null ? role : Role.STUDENT;
        status = status != null ? status : AccountStatus.ACTIVE;
    }

    public UserAccount(Long id, String fullName, String email, String passwordHash, Instant createdAt, Role role, AccountStatus status, String avatarUrl, String avatarPath, Instant avatarUpdatedAt, boolean emailVerified, Long universityId, String universityName, Instant fullNameUpdatedAt, String timezone, String college) {
        this(id, fullName, email, passwordHash, createdAt, role, status, avatarUrl, avatarPath, avatarUpdatedAt, emailVerified, universityId, universityName, fullNameUpdatedAt, timezone, college, null, null, true);
    }

    public UserAccount(Long id, String fullName, String email, String passwordHash, Instant createdAt, Role role, AccountStatus status, String avatarUrl, String avatarPath, Instant avatarUpdatedAt, boolean emailVerified, Long universityId, String universityName, Instant fullNameUpdatedAt, String timezone) {
        this(id, fullName, email, passwordHash, createdAt, role, status, avatarUrl, avatarPath, avatarUpdatedAt, emailVerified, universityId, universityName, fullNameUpdatedAt, timezone, null, null, null, true);
    }

    public UserAccount(Long id, String fullName, String email, String passwordHash, Instant createdAt) {
        this(id, fullName, email, passwordHash, createdAt, Role.STUDENT, AccountStatus.ACTIVE, null, null, null, false, null, null, null, null);
    }

    public UserAccount(Long id, String fullName, String email, String passwordHash, Instant createdAt, Role role, AccountStatus status) {
        this(id, fullName, email, passwordHash, createdAt, role, status, null, null, null, false, null, null, null, null);
    }

    public UserAccount(Long id, String fullName, String email, String passwordHash, Instant createdAt, Role role, AccountStatus status, String avatarUrl) {
        this(id, fullName, email, passwordHash, createdAt, role, status, avatarUrl, null, null, false, null, null, null, null);
    }

    public UserAccount(Long id, String fullName, String email, String passwordHash, Instant createdAt, Role role, AccountStatus status, String avatarUrl, String avatarPath, Instant avatarUpdatedAt) {
        this(id, fullName, email, passwordHash, createdAt, role, status, avatarUrl, avatarPath, avatarUpdatedAt, false, null, null, null, null);
    }

    public UserAccount(Long id, String fullName, String email, String passwordHash, Instant createdAt, Role role, AccountStatus status, String avatarUrl, String avatarPath, Instant avatarUpdatedAt, boolean emailVerified) {
        this(id, fullName, email, passwordHash, createdAt, role, status, avatarUrl, avatarPath, avatarUpdatedAt, emailVerified, null, null, null, null);
    }

    public UserAccount(Long id, String fullName, String email, String passwordHash, Instant createdAt, Role role, AccountStatus status, String avatarUrl, String avatarPath, Instant avatarUpdatedAt, boolean emailVerified, Long universityId, String universityName) {
        this(id, fullName, email, passwordHash, createdAt, role, status, avatarUrl, avatarPath, avatarUpdatedAt, emailVerified, universityId, universityName, null, null);
    }

    public UserAccount(Long id, String fullName, String email, String passwordHash, Instant createdAt, Role role, AccountStatus status, String avatarUrl, String avatarPath, Instant avatarUpdatedAt, boolean emailVerified, Long universityId, String universityName, Instant fullNameUpdatedAt) {
        this(id, fullName, email, passwordHash, createdAt, role, status, avatarUrl, avatarPath, avatarUpdatedAt, emailVerified, universityId, universityName, fullNameUpdatedAt, null);
    }
}
