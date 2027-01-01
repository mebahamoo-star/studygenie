package com.studygenie.backend.dto.auth;

public record RegisterResponse(
        boolean verificationRequired,
        String email,
        String message
) {
}
