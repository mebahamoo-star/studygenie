package com.studygenie.backend.service.auth;

import java.util.Optional;

public interface PasswordResetTokenStore {
    PasswordResetTokenRecord save(PasswordResetTokenRecord record);
    Optional<PasswordResetTokenRecord> findLatestActiveByUserId(Long userId);
    void markUsed(Long id);
    void invalidateAllForUser(Long userId);
}
