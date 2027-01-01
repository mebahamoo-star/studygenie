package com.studygenie.backend.service.auth.inmemory;

import com.studygenie.backend.entity.enums.AccountStatus;
import com.studygenie.backend.entity.enums.Role;
import com.studygenie.backend.exception.DuplicateResourceException;
import com.studygenie.backend.service.auth.UserAccount;
import com.studygenie.backend.service.auth.UserAccountStore;

import java.time.Clock;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.List;
import java.util.ArrayList;

public class InMemoryUserAccountStore implements UserAccountStore {

    private final Map<Long, UserAccount> usersById = new ConcurrentHashMap<>();
    private final Map<String, UserAccount> usersByEmail = new ConcurrentHashMap<>();
    private final Map<Long, EmailVerificationState> verificationByUserId = new ConcurrentHashMap<>();
    private final AtomicLong idGenerator = new AtomicLong(1);
    private final Clock clock;

    public InMemoryUserAccountStore(Clock clock) {
        this.clock = clock;
    }

    @Override
    public Optional<UserAccount> findByEmail(String normalizedEmail) {
        return Optional.ofNullable(usersByEmail.get(normalizedEmail));
    }

    @Override
    public Optional<UserAccount> findById(Long id) {
        return Optional.ofNullable(usersById.get(id));
    }

    @Override
    public boolean existsByEmail(String normalizedEmail) {
        return usersByEmail.containsKey(normalizedEmail);
    }

    @Override
    public List<UserAccount> findAll() {
        return new ArrayList<>(usersById.values());
    }

    @Override
    public UserAccount create(String fullName, String normalizedEmail, String passwordHash) {
        long id = idGenerator.getAndIncrement();
        UserAccount user = new UserAccount(id, fullName, normalizedEmail, passwordHash, clock.instant(), Role.STUDENT, AccountStatus.ACTIVE);
        
        // Atomically put if absent to prevent duplicates
        UserAccount existing = usersByEmail.putIfAbsent(normalizedEmail, user);
        if (existing != null) {
            throw new DuplicateResourceException("Email already exists");
        }
        
        usersById.put(id, user);
        return user;
    }

    @Override
    public UserAccount findOrCreateOAuthUser(String fullName, String normalizedEmail, String provider, String providerId, String avatarUrl) {
        UserAccount existing = usersByEmail.get(normalizedEmail);
        if (existing != null) {
            return existing;
        }
        long id = idGenerator.getAndIncrement();
        UserAccount user = new UserAccount(id, fullName != null ? fullName : "User", normalizedEmail, "oauth-hash", clock.instant(), Role.STUDENT, AccountStatus.ACTIVE, avatarUrl, null, null, true);
        usersByEmail.put(normalizedEmail, user);
        usersById.put(id, user);
        return user;
    }

    @Override
    public void updatePassword(String normalizedEmail, String newPasswordHash) {
        UserAccount existing = usersByEmail.get(normalizedEmail);
        if (existing != null) {
            UserAccount updated = new UserAccount(
                    existing.id(),
                    existing.fullName(),
                    existing.email(),
                    newPasswordHash,
                    existing.createdAt(),
                    existing.role(),
                    existing.status(),
                    existing.avatarUrl(),
                    existing.avatarPath(),
                    existing.avatarUpdatedAt(),
                    existing.emailVerified()
            );
            usersByEmail.put(normalizedEmail, updated);
            usersById.put(existing.id(), updated);
        }
    }

    @Override
    public void updateFullName(Long userId, String fullName) {
        updateFullName(userId, fullName, clock.instant());
    }

    @Override
    public void updateFullName(Long userId, String fullName, Instant fullNameUpdatedAt) {
        UserAccount existing = usersById.get(userId);
        if (existing != null) {
            UserAccount updated = new UserAccount(
                    existing.id(),
                    fullName,
                    existing.email(),
                    existing.passwordHash(),
                    existing.createdAt(),
                    existing.role(),
                    existing.status(),
                    existing.avatarUrl(),
                    existing.avatarPath(),
                    existing.avatarUpdatedAt(),
                    existing.emailVerified(),
                    existing.universityId(),
                    existing.universityName(),
                    fullNameUpdatedAt
            );
            usersByEmail.put(existing.email(), updated);
            usersById.put(userId, updated);
        }
    }

    @Override
    public void updateTimezone(Long userId, String timezone) {
        UserAccount existing = usersById.get(userId);
        if (existing != null) {
            UserAccount updated = new UserAccount(
                    existing.id(),
                    existing.fullName(),
                    existing.email(),
                    existing.passwordHash(),
                    existing.createdAt(),
                    existing.role(),
                    existing.status(),
                    existing.avatarUrl(),
                    existing.avatarPath(),
                    existing.avatarUpdatedAt(),
                    existing.emailVerified(),
                    existing.universityId(),
                    existing.universityName(),
                    existing.fullNameUpdatedAt(),
                    timezone,
                    existing.college()
            );
            usersByEmail.put(existing.email(), updated);
            usersById.put(userId, updated);
        }
    }

    @Override
    public void updateCollege(Long userId, String college) {
        UserAccount existing = usersById.get(userId);
        if (existing != null) {
            UserAccount updated = new UserAccount(
                    existing.id(),
                    existing.fullName(),
                    existing.email(),
                    existing.passwordHash(),
                    existing.createdAt(),
                    existing.role(),
                    existing.status(),
                    existing.avatarUrl(),
                    existing.avatarPath(),
                    existing.avatarUpdatedAt(),
                    existing.emailVerified(),
                    existing.universityId(),
                    existing.universityName(),
                    existing.fullNameUpdatedAt(),
                    existing.timezone(),
                    college
            );
            usersByEmail.put(existing.email(), updated);
            usersById.put(userId, updated);
        }
    }

    @Override
    public void updateRole(Long userId, Role role) {
        UserAccount existing = usersById.get(userId);
        if (existing != null) {
            UserAccount updated = new UserAccount(
                    existing.id(),
                    existing.fullName(),
                    existing.email(),
                    existing.passwordHash(),
                    existing.createdAt(),
                    role != null ? role : Role.STUDENT,
                    existing.status(),
                    existing.avatarUrl(),
                    existing.avatarPath(),
                    existing.avatarUpdatedAt(),
                    existing.emailVerified()
            );
            usersByEmail.put(existing.email(), updated);
            usersById.put(userId, updated);
        }
    }

    @Override
    public void updateStatus(Long userId, AccountStatus status) {
        UserAccount existing = usersById.get(userId);
        if (existing != null) {
            UserAccount updated = new UserAccount(
                    existing.id(),
                    existing.fullName(),
                    existing.email(),
                    existing.passwordHash(),
                    existing.createdAt(),
                    existing.role(),
                    status != null ? status : AccountStatus.ACTIVE,
                    existing.avatarUrl(),
                    existing.avatarPath(),
                    existing.avatarUpdatedAt(),
                    existing.emailVerified()
            );
            usersByEmail.put(existing.email(), updated);
            usersById.put(userId, updated);
        }
    }

    @Override
    public void updateAvatar(Long userId, String avatarUrl, String avatarPath, Instant avatarUpdatedAt) {
        UserAccount existing = usersById.get(userId);
        if (existing != null) {
            UserAccount updated = new UserAccount(
                    existing.id(),
                    existing.fullName(),
                    existing.email(),
                    existing.passwordHash(),
                    existing.createdAt(),
                    existing.role(),
                    existing.status(),
                    avatarUrl,
                    avatarPath,
                    avatarUpdatedAt,
                    existing.emailVerified()
            );
            usersByEmail.put(existing.email(), updated);
            usersById.put(userId, updated);
        }
    }

    @Override
    public void updateEmailVerificationOtp(Long userId, String otpHash, Instant expiresAt, Instant sentAt) {
        UserAccount existing = usersById.get(userId);
        if (existing != null) {
            verificationByUserId.put(userId, new EmailVerificationState(
                    userId,
                    existing.fullName(),
                    existing.email(),
                    existing.emailVerified(),
                    otpHash,
                    expiresAt,
                    sentAt
            ));
        }
    }

    @Override
    public Optional<EmailVerificationState> findEmailVerificationState(String normalizedEmail) {
        UserAccount existing = usersByEmail.get(normalizedEmail);
        if (existing == null) {
            return Optional.empty();
        }
        EmailVerificationState state = verificationByUserId.get(existing.id());
        if (state != null) {
            return Optional.of(new EmailVerificationState(
                    existing.id(),
                    existing.fullName(),
                    existing.email(),
                    existing.emailVerified(),
                    state.otpHash(),
                    state.expiresAt(),
                    state.sentAt()
            ));
        }
        return Optional.of(new EmailVerificationState(
                existing.id(),
                existing.fullName(),
                existing.email(),
                existing.emailVerified(),
                null,
                null,
                null
        ));
    }

    @Override
    public void markEmailVerified(Long userId) {
        UserAccount existing = usersById.get(userId);
        if (existing != null) {
            UserAccount updated = new UserAccount(
                    existing.id(),
                    existing.fullName(),
                    existing.email(),
                    existing.passwordHash(),
                    existing.createdAt(),
                    existing.role(),
                    existing.status(),
                    existing.avatarUrl(),
                    existing.avatarPath(),
                    existing.avatarUpdatedAt(),
                    true
            );
            usersByEmail.put(existing.email(), updated);
            usersById.put(userId, updated);
            verificationByUserId.remove(userId);
        }
    }
}
