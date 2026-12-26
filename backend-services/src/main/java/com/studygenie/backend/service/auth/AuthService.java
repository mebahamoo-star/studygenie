package com.studygenie.backend.service.auth;

import com.studygenie.backend.dto.auth.*;
import com.studygenie.backend.entity.enums.AccountStatus;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.exception.ForbiddenException;
import com.studygenie.backend.exception.TooManyRequestsException;
import com.studygenie.backend.exception.UnauthorizedException;
import com.studygenie.backend.security.JwtService;
import com.studygenie.backend.security.RefreshTokenGenerator;
import com.studygenie.backend.security.UserAccountRequestContext;
import com.studygenie.backend.service.auth.inmemory.InMemoryPasswordResetTokenStore;
import com.studygenie.backend.service.email.EmailService;
import com.studygenie.backend.service.email.EmailValidationService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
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

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final long EMAIL_OTP_EXPIRATION_MINUTES = 10L;
    private static final long EMAIL_RESEND_COOLDOWN_SECONDS = 60L;

    private final UserAccountStore userStore;
    private final RefreshTokenStore refreshStore;
    private final PasswordResetTokenStore passwordResetTokenStore;
    private final JwtService jwtService;
    private final RefreshTokenGenerator refreshTokenGenerator;
    private final PasswordEncoder passwordEncoder;
    private final LoginAttemptService loginAttemptService;
    private final EmailService emailService;
    private final EmailValidationService emailValidationService;
    private final com.studygenie.backend.service.gamification.ActivityService activityService;
    private final Clock clock;
    private final long passwordResetExpirationMinutes;

    public AuthService(UserAccountStore userStore, RefreshTokenStore refreshStore, JwtService jwtService,
                       RefreshTokenGenerator refreshTokenGenerator, PasswordEncoder passwordEncoder,
                       LoginAttemptService loginAttemptService, Clock clock) {
        this(userStore, refreshStore, new InMemoryPasswordResetTokenStore(), jwtService,
                refreshTokenGenerator, passwordEncoder, loginAttemptService, null, null, null, clock, 15L);
    }

    public AuthService(UserAccountStore userStore, RefreshTokenStore refreshStore,
                       PasswordResetTokenStore passwordResetTokenStore, JwtService jwtService,
                       RefreshTokenGenerator refreshTokenGenerator, PasswordEncoder passwordEncoder,
                       LoginAttemptService loginAttemptService, EmailService emailService,
                       Clock clock, long passwordResetExpirationMinutes) {
        this(userStore, refreshStore, passwordResetTokenStore, jwtService,
                refreshTokenGenerator, passwordEncoder, loginAttemptService, emailService, null, null, clock, passwordResetExpirationMinutes);
    }

    @Autowired
    public AuthService(UserAccountStore userStore, RefreshTokenStore refreshStore,
                       PasswordResetTokenStore passwordResetTokenStore, JwtService jwtService,
                       RefreshTokenGenerator refreshTokenGenerator, PasswordEncoder passwordEncoder,
                       LoginAttemptService loginAttemptService, EmailService emailService,
                       EmailValidationService emailValidationService,
                       com.studygenie.backend.service.gamification.ActivityService activityService,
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
        this.emailValidationService = emailValidationService;
        this.activityService = activityService;
        this.clock = clock;
        this.passwordResetExpirationMinutes = passwordResetExpirationMinutes;
    }

    private String normalize(String email) {
        return email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
    }

    public RegisterResponse register(RegisterRequest request) {
        String normalizedEmail = normalize(request.email());
        if (emailValidationService != null) {
            emailValidationService.validateEmailAndDomain(normalizedEmail);
        }

        String hash = passwordEncoder.encode(request.password());
        UserAccount user = userStore.create(request.fullName(), normalizedEmail, hash);
        issueAndSendVerificationOtp(user.id(), user.email(), user.fullName());

        return new RegisterResponse(
                true,
                user.email(),
                "Verification code sent to your email. Please enter the 6-digit code to activate your account."
        );
    }

    public AuthResponse verifyEmail(VerifyEmailRequest request) {
        String normalizedEmail = normalize(request.email());
        UserAccountStore.EmailVerificationState state = userStore.findEmailVerificationState(normalizedEmail)
                .orElseThrow(() -> new BadRequestException("Invalid or expired verification code", "INVALID_OTP"));

        if (state.emailVerified()) {
            UserAccount verifiedUser = userStore.findById(state.userId())
                    .orElseThrow(() -> new BadRequestException("Account not found"));
            return issueTokens(verifiedUser, false);
        }

        if (state.otpHash() == null || state.expiresAt() == null) {
            throw new BadRequestException("No active verification code found. Please request a new code.", "INVALID_OTP");
        }

        if (state.expiresAt().isBefore(clock.instant())) {
            throw new BadRequestException("Verification code has expired. Please request a new code.", "OTP_EXPIRED");
        }

        String submittedHash = refreshTokenGenerator.hashToken(normalizedEmail + ":" + request.otp().trim());
        if (!MessageDigest.isEqual(
                submittedHash.getBytes(StandardCharsets.UTF_8),
                state.otpHash().getBytes(StandardCharsets.UTF_8))) {
            throw new BadRequestException("Invalid verification code", "INVALID_OTP");
        }

        userStore.markEmailVerified(state.userId());
        UserAccount verifiedUser = userStore.findById(state.userId())
                .orElseThrow(() -> new BadRequestException("Account not found"));
        return issueTokens(verifiedUser, false);
    }

    public void resendVerification(ResendVerificationRequest request) {
        String normalizedEmail = normalize(request.email());
        if (emailValidationService != null) {
            emailValidationService.validateEmailAndDomain(normalizedEmail);
        }

        UserAccountStore.EmailVerificationState state = userStore.findEmailVerificationState(normalizedEmail)
                .orElseThrow(() -> new BadRequestException("No account found for this email address", "ACCOUNT_NOT_FOUND"));

        if (state.emailVerified()) {
            throw new BadRequestException("This email address is already verified. Please log in.", "ALREADY_VERIFIED");
        }

        Instant now = clock.instant();
        if (state.sentAt() != null && state.sentAt().plusSeconds(EMAIL_RESEND_COOLDOWN_SECONDS).isAfter(now)) {
            throw new TooManyRequestsException("Please wait 60 seconds before requesting another verification code.", "RESEND_COOLDOWN");
        }

        issueAndSendVerificationOtp(state.userId(), state.email(), state.fullName());
    }

    private void issueAndSendVerificationOtp(Long userId, String normalizedEmail, String fullName) {
        String code = String.format("%06d", SECURE_RANDOM.nextInt(1_000_000));
        String otpHash = refreshTokenGenerator.hashToken(normalizedEmail + ":" + code);
        Instant now = clock.instant();
        Instant expiresAt = now.plus(EMAIL_OTP_EXPIRATION_MINUTES, ChronoUnit.MINUTES);

        userStore.updateEmailVerificationOtp(userId, otpHash, expiresAt, now);

        if (emailService != null) {
            emailService.sendVerificationOtpEmail(normalizedEmail, fullName, code);
        }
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

        if (!user.emailVerified()) {
            throw new ForbiddenException("Please verify your email address before logging in.", "EMAIL_NOT_VERIFIED");
        }

        loginAttemptService.loginSucceeded(attemptKey);
        if (request.timezone() != null && !request.timezone().isBlank()) {
            try {
                java.time.ZoneId zone = java.time.ZoneId.of(request.timezone().trim());
                userStore.updateTimezone(user.id(), zone.getId());
                user = userStore.findById(user.id()).orElse(user);
            } catch (java.time.DateTimeException e) {
                log.warn("Ignoring invalid timezone '{}' during login for user {}: {}", request.timezone(), user.id(), e.getMessage());
            }
        }
        recordDailyLogin(user);
        return issueTokens(user, request.rememberMe());
    }

    private void recordDailyLogin(UserAccount user) {
        if (user == null) return;
        if (activityService == null) {
            log.warn("ActivityService is not available; skipping DAILY_LOGIN for user {}", user.id());
            return;
        }
        try {
            java.time.ZoneId zone = activityService.resolveUserZone(user.id());
            java.time.LocalDate today = java.time.LocalDate.now(clock.withZone(zone));
            activityService.recordActivity(
                    user.id(),
                    com.studygenie.backend.enums.ActionType.DAILY_LOGIN,
                    user.id() + ":LOGIN:" + today,
                    1,
                    user.fullName()
            );
        } catch (Exception e) {
            log.warn("Failed to record DAILY_LOGIN for user {}: {}", user.id(), e.getMessage(), e);
        }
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
        recordDailyLogin(user);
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

    /**
     * Reuses the UserAccount already loaded in the current HTTP request by JwtAuthenticationFilter
     * (when present) so GET /api/auth/me executes at most 1 SQL query total.
     */
    public UserSummary getMeFromCurrentRequest(Long userId) {
        UserAccount requestCached = UserAccountRequestContext.getIfMatching(userId);
        if (requestCached != null) {
            if (requestCached.status() == AccountStatus.SUSPENDED) {
                refreshStore.revokeAllForUser(requestCached.id());
                throw new ForbiddenException("Account is suspended");
            }
            return toUserSummary(requestCached);
        }
        return getMe(userId);
    }

    public static final long USERNAME_CHANGE_COOLDOWN_DAYS = 14L;

    public UserSummary updateProfile(Long userId, UpdateProfileRequest request) {
        UserAccount user = requireActiveUser(userId);
        String trimmedName = request.fullName().trim();
        boolean nameChanged = !trimmedName.equals(user.fullName());

        if (nameChanged && user.fullNameUpdatedAt() != null) {
            Instant now = clock.instant();
            Instant availableAt = user.fullNameUpdatedAt().plus(java.time.Duration.ofDays(USERNAME_CHANGE_COOLDOWN_DAYS));
            if (now.isBefore(availableAt)) {
                long remainingSeconds = java.time.Duration.between(now, availableAt).getSeconds();
                long remainingDays = Math.max(1L, (remainingSeconds + 86399L) / 86400L);
                throw new BadRequestException(
                        "You can only change your username once every 14 days. Try again in " + remainingDays + " day(s)."
                );
            }
        }

        String nextName = user.fullName();
        Instant nextNameUpdatedAt = user.fullNameUpdatedAt();
        if (nameChanged) {
            nextName = trimmedName;
            nextNameUpdatedAt = clock.instant();
            userStore.updateFullName(user.id(), nextName, nextNameUpdatedAt);
        }

        String nextCollege = user.college();
        if (request.college() != null) {
            String trimmedCollege = request.college().trim();
            nextCollege = trimmedCollege.isEmpty() ? null : trimmedCollege;
            if (!java.util.Objects.equals(nextCollege, user.college())) {
                userStore.updateCollege(user.id(), nextCollege);
            }
        }

        return new UserSummary(
                user.id(),
                nextName,
                user.email(),
                user.role().name(),
                user.status().name(),
                user.avatarUrl(),
                user.avatarUpdatedAt(),
                user.universityId(),
                user.universityName(),
                nextNameUpdatedAt,
                user.timezone(),
                nextCollege,
                user.collegeId(),
                user.department(),
                user.showInCommunityLists()
        );
    }

    public UserSummary updateTimezone(Long userId, String rawTimezone) {
        UserAccount user = requireActiveUser(userId);
        if (rawTimezone == null || rawTimezone.isBlank()) {
            throw new BadRequestException("Timezone must not be blank");
        }
        final java.time.ZoneId zone;
        try {
            zone = java.time.ZoneId.of(rawTimezone.trim());
        } catch (java.time.DateTimeException e) {
            throw new BadRequestException("Invalid timezone: " + rawTimezone);
        }
        userStore.updateTimezone(user.id(), zone.getId());
        return new UserSummary(
                user.id(),
                user.fullName(),
                user.email(),
                user.role().name(),
                user.status().name(),
                user.avatarUrl(),
                user.avatarUpdatedAt(),
                user.universityId(),
                user.universityName(),
                user.fullNameUpdatedAt(),
                zone.getId(),
                user.college(),
                user.collegeId(),
                user.department(),
                user.showInCommunityLists()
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
                updatedAt,
                user.universityId(),
                user.universityName(),
                user.fullNameUpdatedAt(),
                user.timezone(),
                user.college(),
                user.collegeId(),
                user.department(),
                user.showInCommunityLists()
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
                user.avatarUpdatedAt(),
                user.universityId(),
                user.universityName(),
                user.fullNameUpdatedAt(),
                user.timezone(),
                user.college(),
                user.collegeId(),
                user.department(),
                user.showInCommunityLists()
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

    public int logoutAllDevices(Long userId) {
        UserAccount user = requireActiveUser(userId);
        return refreshStore.revokeAllForUserAndCount(user.id());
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
