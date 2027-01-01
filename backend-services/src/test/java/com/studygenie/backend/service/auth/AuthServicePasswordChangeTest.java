package com.studygenie.backend.service.auth;

import com.studygenie.backend.dto.auth.ChangePasswordRequest;
import com.studygenie.backend.dto.auth.LoginRequest;
import com.studygenie.backend.dto.auth.RegisterRequest;
import com.studygenie.backend.dto.auth.UpdateProfileRequest;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.exception.UnauthorizedException;
import com.studygenie.backend.security.JwtProperties;
import com.studygenie.backend.security.JwtService;
import com.studygenie.backend.security.RefreshTokenGenerator;
import com.studygenie.backend.service.auth.inmemory.InMemoryRefreshTokenStore;
import com.studygenie.backend.service.auth.inmemory.InMemoryUserAccountStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.junit.jupiter.api.Assertions.*;

class AuthServicePasswordChangeTest {

    private InMemoryUserAccountStore userStore;
    private AuthService authService;

    @BeforeEach
    void setUp() {
        Clock fixedClock = Clock.fixed(Instant.parse("2026-12-03T10:00:00Z"), ZoneOffset.UTC);
        userStore = new InMemoryUserAccountStore(fixedClock);
        InMemoryRefreshTokenStore refreshStore = new InMemoryRefreshTokenStore();
        JwtProperties jwtProps = new JwtProperties(
                "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
                "studygenie-test",
                900000L,
                604800000L,
                2592000000L
        );
        JwtService jwtService = new JwtService(jwtProps, fixedClock);
        RefreshTokenGenerator tokenGen = new RefreshTokenGenerator();
        BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();
        LoginAttemptService attempts = new LoginAttemptService(5, 15, fixedClock);

        authService = new AuthService(userStore, refreshStore, jwtService, tokenGen, encoder, attempts, fixedClock);
    }

    @Test
    void changePassword_allowsNewPasswordAndRejectsOldPassword_andUpdatesDisplayName() {
        authService.register(new RegisterRequest("Old Name", "student@ksu.edu.sa", "OldPass123!"));
        Long userId = userStore.findByEmail("student@ksu.edu.sa").orElseThrow().id();
        userStore.markEmailVerified(userId);

        // Update display name
        var updatedUser = authService.updateProfile(userId, new UpdateProfileRequest("New Display Name"));
        assertEquals("New Display Name", updatedUser.fullName());
        assertEquals("New Display Name", authService.getMe(userId).fullName());

        // Wrong current password rejected
        assertThrows(BadRequestException.class, () ->
                authService.changePassword(userId, new ChangePasswordRequest("WrongPass1!", "NewPass456!")));

        // Change from OldPass123! -> NewPass456!
        authService.changePassword(userId, new ChangePasswordRequest("OldPass123!", "NewPass456!"));

        // Old password fails
        assertThrows(UnauthorizedException.class, () ->
                authService.login(new LoginRequest("student@ksu.edu.sa", "OldPass123!", false), "127.0.0.1"));

        // New password succeeds
        var loggedIn = authService.login(new LoginRequest("student@ksu.edu.sa", "NewPass456!", false), "127.0.0.1");
        assertNotNull(loggedIn.accessToken());
        assertEquals("New Display Name", loggedIn.user().fullName());
    }
}
