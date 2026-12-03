package com.studygenie.backend.service.auth;

import com.studygenie.backend.dto.auth.*;
import com.studygenie.backend.entity.enums.AccountStatus;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.exception.ForbiddenException;
import com.studygenie.backend.exception.TooManyRequestsException;
import com.studygenie.backend.exception.UnauthorizedException;
import com.studygenie.backend.security.JwtService;
import com.studygenie.backend.security.RefreshTokenGenerator;
import com.studygenie.backend.service.auth.inmemory.InMemoryPasswordResetTokenStore;
import com.studygenie.backend.service.email.EmailService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Locale;

@Service
public class AuthService {

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final UserAccountStore userStore;
    private final RefreshTokenStore refreshStore;
    private final PasswordResetTokenStore passwordResetTokenStore;
    private final JwtService jwtService;
    private final RefreshTokenGenerator refreshTokenGenerator;
    private final PasswordEncoder passwordEncoder;
    private final LoginAttemptService loginAttemptService;
    private final EmailService emailService;
    private final Clock clock;
    private final long passwordResetExpirationMinutes;

    public AuthService(UserAccountStore userStore, RefreshTokenStore refreshStore, JwtService jwtService,
                       RefreshTokenGenerator refreshTokenGenerator, PasswordEncoder passwordEncoder,
                       LoginAttemptService loginAttemptService, Clock clock) {
        this(userStore, refreshStore, new InMemoryPasswordResetTokenStore(), jwtService,
                refreshTokenGenerator, passwordEncoder, loginAttemptService, null, clock, 15L);
    }

    @Autowired
    public AuthService(UserAccountStore userStore, RefreshTokenStore refreshStore,
                       PasswordResetTokenStore passwordResetTokenStore, JwtService jwtService,
                       RefreshTokenGenerator refreshTokenGenerator, PasswordEncoder passwordEncoder,
                       LoginAttemptService loginAttemptService, EmailService emailService,
                       Clock clock,
                       @Value("${auth.password-reset.expiration-minutes:15}") long passwordResetExpirationMinutes) {
        this.userStore = userStore;
        this.refreshStore = refreshStore;
        this.passwordResetTokenStore = passwordResetTokenStore;
        this.jwtService = jwtService;
        this.refreshTokenGenerator = refreshTokenGenerator;
        this.passwordEncoder = passwordEncoder;
        this.loginAttemptService = loginAttemptService;
        this.emailService = emailService;
        this.clock = clock;
        this.passwordResetExpirationMinutes = passwordResetExpirationMinutes;
    }

    private String normalize(String email) {
        return email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
    }

    public AuthResponse register(RegisterRequest request) {
        String normalizedEmail = normalize(request.email());
        String hash = passwordEncoder.encode(request.password());
        
        UserAccount user = userStore.create(request.fullName(), normalizedEmail, hash);
        
        return issueTokens(user, false);
    }

    public AuthResponse login(LoginRequest request, String remoteAddr) {
        String normalizedEmail = normalize(request.email());
        String attemptKey = normalizedEmail + "|" + remoteAddr;

        if (loginAttemptService.isBlocked(attemptKey)) {
            throw new TooManyRequestsException("Too many attempts. Try again later.");
        }

        UserAccount user = userStore.findByEmail(normalizedEmail).orElse(null);
        
        boolean matches = false;
        if (user != null) {
            matches = passwordEncoder.matches(request.password(), user.passwordHash());
        } else {
            // Dummy check to prevent timing attacks
            passwordEncoder.matches(request.password(), "$2a$10$dummyhashdummyhashdummyhashdummyhashdummyhashdummyhash");
        }

        if (!matches) {
            loginAttemptService.loginFailed(attemptKey);
            throw new UnauthorizedException("Invalid email or password");
        }

        if (user.status() == AccountStatus.SUSPENDED) {
            refreshStore.revokeAllForUser(user.id());
            throw new ForbiddenException("Account is suspended");
        }

        loginAttemptService.loginSucceeded(attemptKey);
        return issueTokens(user, request.rememberMe());
    }

    public AuthResponse refresh(RefreshRequest request) {
        String tokenHash = refreshTokenGenerator.hashToken(request.refreshToken());
        RefreshTokenRecord record = refreshStore.findByTokenHash(tokenHash)
                .orElseThrow(() -> new UnauthorizedException("Invalid refresh token"));

        if (record.revoked()) {
            refreshStore.revokeAllForUser(record.userId());
            throw new UnauthorizedException("Invalid refresh token");
        }

        if (record.expiresAt().isBefore(clock.instant())) {
            throw new UnauthorizedException("Refresh token expired");
        }

        UserAccount user = userStore.findById(record.userId())
                .orElseThrow(() -> new UnauthorizedException("Invalid refresh token")); // User deleted

        if (user.status() == AccountStatus.SUSPENDED) {
            refreshStore.revokeAllForUser(user.id());
            throw new ForbiddenException("Account is suspended");
        }

        refreshStore.revoke(record.id());
        
        return issueTokens(user, record.rememberMe());
    }

    public void logout(LogoutRequest request) {
        String tokenHash = refreshTokenGenerator.hashToken(request.refreshToken());
        refreshStore.findByTokenHash(tokenHash).ifPresent(r -> refreshStore.revoke(r.id()));
    }

    public UserSummary getMe(Long userId) {
        UserAccount user = requireActiveUser(userId);
        return toUserSummary(user);
    }

    public UserSummary updateProfile(Long userId, UpdateProfileRequest request) {
        UserAccount user = requireActiveUser(userId);
        String trimmedName = request.fullName().trim();
        userStore.updateFullName(user.id(), trimmedName);
        return new UserSummary(
                user.id(),
                trimmedName,
                user.email(),
                user.role().name(),
                user.status().name(),
                user.avatarUrl(),
                user.avatarUpdatedAt()
        );
    }

    public String getAvatarPath(Long userId) {
        return requireActiveUser(userId).avatarPath();
    }

    public UserSummary updateAvatar(Long userId, String avatarUrl, String avatarPath, Instant updatedAt) {
        UserAccount user = requireActiveUser(userId);
        userStore.updateAvatar(user.id(), avatarUrl, avatarPath, updatedAt);
        return new UserSummary(
                user.id(),
                user.fullName(),
                user.email(),
                user.role().name(),
                user.status().name(),
                avatarUrl,
                updatedAt
        );
    }

    public UserSummary updateAvatarUrl(Long userId, String avatarUrl) {
        Instant now = avatarUrl != null ? clock.instant() : null;
        return updateAvatar(userId, avatarUrl, null, now);
    }

    private UserSummary toUserSummary(UserAccount user) {
        return new UserSummary(
                user.id(),
                user.fullName(),
                user.email(),
                user.role().name(),
                user.status().name(),
                user.avatarUrl(),
                user.avatarUpdatedAt()
        );
    }

    public void changePassword(Long userId, ChangePasswordRequest request) {
        UserAccount user = requireActiveUser(userId);
        if (!passwordEncoder.matches(request.currentPassword(), user.passwordHash())) {
            throw new BadRequestException("Current password is incorrect");
        }
        if (passwordEncoder.matches(request.newPassword(), user.passwordHash())) {
            throw new BadRequestException("New password must be different from the current password");
        }
        String newPasswordHash = passwordEncoder.encode(request.newPassword());
        userStore.updatePasswordById(user.id(), newPasswordHash);
        refreshStore.revokeAllForUser(user.id());
    }

    private UserAccount requireActiveUser(Long userId) {
        UserAccount user = userStore.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("Unauthorized"));
        if (user.status() == AccountStatus.SUSPENDED) {
            refreshStore.revokeAllForUser(user.id());
            throw new ForbiddenException("Account is suspended");
        }
        return user;
    }

    public AuthResponse issueTokens(UserAccount user, boolean rememberMe) {
        if (user.status() == AccountStatus.SUSPENDED) {
            refreshStore.revokeAllForUser(user.id());
            throw new ForbiddenException("Account is suspended");
        }

        String accessToken = jwtService.generateAccessToken(user.id(), user.email(), user.role());
        String refreshToken = refreshTokenGenerator.generateToken();
        String refreshTokenHash = refreshTokenGenerator.hashToken(refreshToken);

        long refreshTtl = rememberMe ? jwtService.rememberMeExpirationMs() : jwtService.refreshExpirationMs();
        Instant refreshExpiresAt = clock.instant().plusMillis(refreshTtl);

        RefreshTokenRecord rtr = new RefreshTokenRecord(
                null, user.id(), refreshTokenHash, clock.instant(), refreshExpiresAt, rememberMe, false
        );
        refreshStore.save(rtr);

        UserSummary summary = toUserSummary(user);
        return new AuthResponse(
                accessToken, refreshToken, jwtService.accessTokenTtlSeconds(), refreshTtl / 1000, summary
        );
    }

    public void forgotPassword(ForgotPasswordRequest request) {
        String normalizedEmail = normalize(request.email());
        userStore.findByEmail(normalizedEmail).ifPresent(user -> {
            if (user.status() == AccountStatus.SUSPENDED) {
                return;
            }
            passwordResetTokenStore.invalidateAllForUser(user.id());

            String code = String.format("%06d", SECURE_RANDOM.nextInt(1_000_000));
            String tokenHash = refreshTokenGenerator.hashToken(normalizedEmail + ":" + code);
            Instant now = clock.instant();
            Instant expiresAt = now.plus(passwordResetExpirationMinutes, ChronoUnit.MINUTES);

            passwordResetTokenStore.save(new PasswordResetTokenRecord(
                    null, user.id(), tokenHash, now, expiresAt, false
            ));

            if (emailService != null) {
                emailService.sendPasswordResetEmail(user.email(), user.fullName(), code);
            }
        });
    }

    public void verifyResetCode(VerifyResetCodeRequest request) {
        validateResetCode(request.email(), request.code());
    }

    public void resetPassword(ResetPasswordRequest request) {
        ValidatedResetToken validated = validateResetCode(request.email(), request.code());
        String newPasswordHash = passwordEncoder.encode(request.newPassword());
        userStore.updatePasswordById(validated.user().id(), newPasswordHash);
        passwordResetTokenStore.markUsed(validated.tokenRecord().id());
        refreshStore.revokeAllForUser(validated.user().id());
    }

    private ValidatedResetToken validateResetCode(String email, String code) {
        String normalizedEmail = normalize(email);
        UserAccount user = userStore.findByEmail(normalizedEmail)
                .orElseThrow(() -> new BadRequestException("Invalid or expired verification code"));

        if (user.status() == AccountStatus.SUSPENDED) {
            throw new ForbiddenException("Account is suspended");
        }

        PasswordResetTokenRecord tokenRecord = passwordResetTokenStore.findLatestActiveByUserId(user.id())
                .orElseThrow(() -> new BadRequestException("Invalid or expired verification code"));

        if (tokenRecord.used() || !tokenRecord.expiresAt().isAfter(clock.instant())) {
            throw new BadRequestException("Verification code has expired. Please request a new one.");
        }

        String submittedHash = refreshTokenGenerator.hashToken(normalizedEmail + ":" + code.trim());
        if (!MessageDigest.isEqual(
                submittedHash.getBytes(StandardCharsets.UTF_8),
                tokenRecord.tokenHash().getBytes(StandardCharsets.UTF_8))) {
            throw new BadRequestException("Invalid verification code");
        }

        return new ValidatedResetToken(user, tokenRecord);
    }

    private record ValidatedResetToken(UserAccount user, PasswordResetTokenRecord tokenRecord) {}
}
