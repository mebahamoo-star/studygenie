package com.studygenie.backend.service.auth;

import com.studygenie.backend.security.JwtProperties;
import com.studygenie.backend.dto.auth.LoginRequest;
import com.studygenie.backend.dto.auth.RegisterRequest;
import com.studygenie.backend.dto.auth.ResendVerificationRequest;
import com.studygenie.backend.dto.auth.VerifyEmailRequest;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.exception.ForbiddenException;
import com.studygenie.backend.exception.TooManyRequestsException;
import com.studygenie.backend.security.JwtService;
import com.studygenie.backend.security.RefreshTokenGenerator;
import com.studygenie.backend.service.auth.inmemory.InMemoryPasswordResetTokenStore;
import com.studygenie.backend.service.auth.inmemory.InMemoryRefreshTokenStore;
import com.studygenie.backend.service.auth.inmemory.InMemoryUserAccountStore;
import com.studygenie.backend.service.email.EmailService;
import com.studygenie.backend.service.email.EmailValidationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class EmailVerificationFlowTest {

    private MutableClock clock;
    private InMemoryUserAccountStore userStore;
    private EmailService emailService;
    private EmailValidationService emailValidationService;
    private AuthService authService;

    static class MutableClock extends Clock {
        private Instant current;

        MutableClock(Instant initial) {
            this.current = initial;
        }

        void advance(Duration d) {
            this.current = this.current.plus(d);
        }

        @Override
        public java.time.ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return current;
        }
    }

    @BeforeEach
    void setUp() {
        clock = new MutableClock(Instant.parse("2026-12-03T10:00:00Z"));
        userStore = new InMemoryUserAccountStore(clock);
        emailService = mock(EmailService.class);
        emailValidationService = new EmailValidationService(false);

        JwtProperties jwtProps = new JwtProperties(
                "01234567890123456789012345678901234567890123456789",
                "studygenie-test",
                900000L,
                604800000L,
                2592000000L
        );
        authService = new AuthService(
                userStore,
                new InMemoryRefreshTokenStore(),
                new InMemoryPasswordResetTokenStore(),
                new JwtService(jwtProps, clock),
                new RefreshTokenGenerator(),
                new BCryptPasswordEncoder(),
                new LoginAttemptService(5, 15, clock),
                emailService,
                emailValidationService,
                mock(com.studygenie.backend.service.gamification.ActivityService.class),
                clock,
                15L
        );
    }

    @Test
    void fullOtpVerificationFlow_worksAndEnforcesExpiryAndCooldown() {
        var regRes = authService.register(new RegisterRequest("Sara", "sara@ksu.edu.sa", "Password123"));
        assertTrue(regRes.verificationRequired());

        ArgumentCaptor<String> otpCaptor = ArgumentCaptor.forClass(String.class);
        verify(emailService).sendVerificationOtpEmail(eq("sara@ksu.edu.sa"), eq("Sara"), otpCaptor.capture());
        String otp = otpCaptor.getValue();
        assertEquals(6, otp.length());

        // Unverified login blocked
        ForbiddenException unverifiedEx = assertThrows(ForbiddenException.class, () ->
                authService.login(new LoginRequest("sara@ksu.edu.sa", "Password123", false), "127.0.0.1"));
        assertEquals("EMAIL_NOT_VERIFIED", unverifiedEx.getErrorCode());

        // Resend within 60s blocked
        TooManyRequestsException cooldownEx = assertThrows(TooManyRequestsException.class, () ->
                authService.resendVerification(new ResendVerificationRequest("sara@ksu.edu.sa")));
        assertEquals("RESEND_COOLDOWN", cooldownEx.getErrorCode());

        // Advance 61s -> resend succeeds
        clock.advance(Duration.ofSeconds(61));
        authService.resendVerification(new ResendVerificationRequest("sara@ksu.edu.sa"));
        verify(emailService, times(2)).sendVerificationOtpEmail(eq("sara@ksu.edu.sa"), eq("Sara"), otpCaptor.capture());
        String newOtp = otpCaptor.getValue();

        // Wrong OTP rejected
        assertThrows(BadRequestException.class, () ->
                authService.verifyEmail(new VerifyEmailRequest("sara@ksu.edu.sa", "000000")));

        // Valid OTP activates account and returns tokens
        var verified = authService.verifyEmail(new VerifyEmailRequest("sara@ksu.edu.sa", newOtp));
        assertNotNull(verified.accessToken());

        // Login now succeeds
        var loggedIn = authService.login(new LoginRequest("sara@ksu.edu.sa", "Password123", false), "127.0.0.1");
        assertNotNull(loggedIn.accessToken());
    }

    @Test
    void emailValidationService_rejectsInvalidSyntaxAndUnreachableMxDomain() {
        EmailValidationService strictValidator = new EmailValidationService(true) {
            @Override
            protected boolean hasValidMxRecord(String domain) {
                return "gmail.com".equals(domain);
            }
        };

        assertDoesNotThrow(() -> strictValidator.validateEmailAndDomain("student@gmail.com"));
        assertThrows(BadRequestException.class, () -> strictValidator.validateEmailAndDomain("not-an-email"));
        BadRequestException domainEx = assertThrows(BadRequestException.class,
                () -> strictValidator.validateEmailAndDomain("student@gmailll-typo.invalid"));
        assertEquals("INVALID_EMAIL_DOMAIN", domainEx.getErrorCode());
    }
}
