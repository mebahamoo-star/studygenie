package com.studygenie.backend.service.auth;

import java.time.Instant;

public record PasswordResetTokenRecord(
        Long id,
        Long userId,
        String tokenHash,
        Instant createdAt,
        Instant expiresAt,
        boolean used
) {}
