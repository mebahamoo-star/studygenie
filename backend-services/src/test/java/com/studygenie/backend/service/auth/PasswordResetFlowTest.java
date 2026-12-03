package com.studygenie.backend.service.auth;

import com.studygenie.backend.dto.auth.ForgotPasswordRequest;
import com.studygenie.backend.dto.auth.LoginRequest;
import com.studygenie.backend.dto.auth.RegisterRequest;
import com.studygenie.backend.dto.auth.ResetPasswordRequest;
import com.studygenie.backend.dto.auth.VerifyResetCodeRequest;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.exception.EmailDeliveryException;
import com.studygenie.backend.security.JwtProperties;
import com.studygenie.backend.security.JwtService;
import com.studygenie.backend.security.RefreshTokenGenerator;
import com.studygenie.backend.service.auth.inmemory.InMemoryPasswordResetTokenStore;
import com.studygenie.backend.service.auth.inmemory.InMemoryRefreshTokenStore;
import com.studygenie.backend.service.auth.inmemory.InMemoryUserAccountStore;
import com.studygenie.backend.service.email.EmailService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class PasswordResetFlowTest {

    private AtomicReference<Instant> currentTime;
    private InMemoryUserAccountStore userStore;
    private EmailService emailService;
    private AuthService authService;

    @BeforeEach
    void setUp() {
        currentTime = new AtomicReference<>(Instant.parse("2026-12-03T10:00:00Z"));
        Clock mutableClock = new Clock() {
            @Override
            public ZoneId getZone() {
                return ZoneOffset.UTC;
            }

            @Override
            public Clock withZone(ZoneId zone) {
                return this;
            }

            @Override
            public Instant instant() {
                return currentTime.get();
            }
        };

        userStore = new InMemoryUserAccountStore(mutableClock);
        InMemoryRefreshTokenStore refreshStore = new InMemoryRefreshTokenStore();
        InMemoryPasswordResetTokenStore resetTokenStore = new InMemoryPasswordResetTokenStore();
        JwtProperties jwtProps = new JwtProperties(
                "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
                "studygenie-test",
                900000L,
                604800000L,
                2592000000L
        );
        JwtService jwtService = new JwtService(jwtProps, mutableClock);
        RefreshTokenGenerator tokenGen = new RefreshTokenGenerator();
        BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();
        LoginAttemptService attempts = new LoginAttemptService(5, 15, mutableClock);
        emailService = mock(EmailService.class);

        authService = new AuthService(
                userStore, refreshStore, resetTokenStore, jwtService,
                tokenGen, encoder, attempts, emailService, mutableClock, 15L
        );
    }

    @Test
    void forgotAndResetPassword_succeedsWithValidCode_andRejectsReuse() {
        authService.register(new RegisterRequest("Test Student", "student@example.com", "OldPass123!"));
        userStore.markEmailVerified(userStore.findByEmail("student@example.com").orElseThrow().id());

        authService.forgotPassword(new ForgotPasswordRequest("student@example.com"));

        ArgumentCaptor<String> codeCaptor = ArgumentCaptor.forClass(String.class);
        verify(emailService).sendPasswordResetEmail(eq("student@example.com"), eq("Test Student"), codeCaptor.capture());
        String code = codeCaptor.getValue();
        assertEquals(6, code.length());

        // Wrong code fails verification and reset
        assertThrows(BadRequestException.class, () ->
                authService.verifyResetCode(new VerifyResetCodeRequest("student@example.com", "000000")));
        assertThrows(BadRequestException.class, () ->
                authService.resetPassword(new ResetPasswordRequest("student@example.com", "000000", "NewPass123!")));

        // Valid code passes verification without consuming the token
        authService.verifyResetCode(new VerifyResetCodeRequest("student@example.com", code));

        // Valid code resets password
        authService.resetPassword(new ResetPasswordRequest("student@example.com", code, "NewPass123!"));

        // Login with new password succeeds
        var loginResp = authService.login(new LoginRequest("student@example.com", "NewPass123!", false), "127.0.0.1");
        assertNotNull(loginResp.accessToken());

        // Reusing the same code fails
        assertThrows(BadRequestException.class, () ->
                authService.resetPassword(new ResetPasswordRequest("student@example.com", code, "AnotherPass123!")));
    }

    @Test
    void resetPassword_rejectsExpiredCode() {
        authService.register(new RegisterRequest("Test Student", "expired@example.com", "OldPass123!"));
        authService.forgotPassword(new ForgotPasswordRequest("expired@example.com"));

        ArgumentCaptor<String> codeCaptor = ArgumentCaptor.forClass(String.class);
        verify(emailService).sendPasswordResetEmail(eq("expired@example.com"), eq("Test Student"), codeCaptor.capture());

        // Advance time by 16 minutes
        currentTime.set(Instant.parse("2026-12-03T10:16:00Z"));

        assertThrows(BadRequestException.class, () ->
                authService.resetPassword(new ResetPasswordRequest("expired@example.com", codeCaptor.getValue(), "NewPass123!")));
    }

    @Test
    void forgotPassword_unknownEmailDoesNotSendEmail() {
        authService.forgotPassword(new ForgotPasswordRequest("unknown@example.com"));
        verifyNoInteractions(emailService);
    }

    @Test
    void forgotPassword_propagatesEmailDeliveryException() {
        authService.register(new RegisterRequest("Test Student", "fail@example.com", "OldPass123!"));
        doThrow(new EmailDeliveryException("SMTP error"))
                .when(emailService).sendPasswordResetEmail(eq("fail@example.com"), eq("Test Student"), anyString());

        assertThrows(EmailDeliveryException.class, () ->
                authService.forgotPassword(new ForgotPasswordRequest("fail@example.com")));
    }
}
