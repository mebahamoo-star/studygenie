package com.studygenie.backend.service.auth;

import com.studygenie.backend.entity.enums.AccountStatus;
import com.studygenie.backend.entity.enums.Role;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface UserAccountStore {
    Optional<UserAccount> findByEmail(String normalizedEmail);
    Optional<UserAccount> findById(Long id);
    boolean existsByEmail(String normalizedEmail);
    List<UserAccount> findAll();
    UserAccount create(String fullName, String normalizedEmail, String passwordHash);
    UserAccount findOrCreateOAuthUser(String fullName, String normalizedEmail, String provider, String providerId, String avatarUrl);
    void updatePassword(String normalizedEmail, String newPasswordHash);

    default void updatePasswordById(Long userId, String newPasswordHash) {
        findById(userId).ifPresent(user -> updatePassword(user.email(), newPasswordHash));
    }

    default void updateFullName(Long userId, String fullName) {
    }

    default void updateFullName(Long userId, String fullName, Instant fullNameUpdatedAt) {
        updateFullName(userId, fullName);
    }

    default void updateTimezone(Long userId, String timezone) {
    }

    default void updateCollege(Long userId, String college) {
    }

    default void updateAvatarUrl(Long userId, String avatarUrl) {
        updateAvatar(userId, avatarUrl, null, avatarUrl != null ? Instant.now() : null);
    }

    default void updateAvatar(Long userId, String avatarUrl, String avatarPath, Instant avatarUpdatedAt) {
    }

    default void updateRole(Long userId, Role role) {
    }

    default void updateStatus(Long userId, AccountStatus status) {
    }

    default void updateEmailVerificationOtp(Long userId, String otpHash, Instant expiresAt, Instant sentAt) {
    }

    default Optional<EmailVerificationState> findEmailVerificationState(String normalizedEmail) {
        return Optional.empty();
    }

    default void markEmailVerified(Long userId) {
    }

    record EmailVerificationState(
            Long userId,
            String fullName,
            String email,
            boolean emailVerified,
            String otpHash,
            Instant expiresAt,
            Instant sentAt
    ) {
    }
}
