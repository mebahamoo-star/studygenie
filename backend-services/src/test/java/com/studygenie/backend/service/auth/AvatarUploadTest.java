package com.studygenie.backend.service.auth;

import com.studygenie.backend.controller.v1.UserProfileController;
import com.studygenie.backend.dto.auth.RegisterRequest;
import com.studygenie.backend.dto.auth.UpdateProfileRequest;
import com.studygenie.backend.entity.enums.Role;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.security.JwtProperties;
import com.studygenie.backend.security.JwtService;
import com.studygenie.backend.security.RefreshTokenGenerator;
import com.studygenie.backend.service.auth.inmemory.InMemoryRefreshTokenStore;
import com.studygenie.backend.service.auth.inmemory.InMemoryUserAccountStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class AvatarUploadTest {

    private InMemoryUserAccountStore userStore;
    private AuthService authService;
    private AvatarStorageService avatarStorageService;
    private UserProfileController controller;
    private List<String> uploadedUrls;
    private List<String> deletedUrls;

    private static final byte[] VALID_PNG = new byte[]{
            (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D
    };
    private static final byte[] VALID_JPEG = new byte[]{
            (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0x00, 0x10, 0x4A, 0x46
    };

    @BeforeEach
    void setUp() {
        uploadedUrls = new ArrayList<>();
        deletedUrls = new ArrayList<>();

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

        AvatarStorageService.StorageTransport mockTransport = new AvatarStorageService.StorageTransport() {
            @Override
            public int upload(String url, String key, String contentType, byte[] bytes) {
                uploadedUrls.add(url);
                return 200;
            }

            @Override
            public int delete(String url, String key) {
                deletedUrls.add(url);
                return 200;
            }
        };

        avatarStorageService = new AvatarStorageService(
                "https://test-project.supabase.co",
                "test-service-role-key",
                "avatars",
                mockTransport
        );
        controller = new UserProfileController(authService, avatarStorageService);
    }

    @Test
    void uploadReplaceRemoveAndDisplayNameUpdate_useSupabaseStorageAndPreserveAvatar() throws InterruptedException {
        authService.register(new RegisterRequest("Student One", "avatar@ksu.edu.sa", "Pass1234!"));
        Long userId = userStore.findByEmail("avatar@ksu.edu.sa").orElseThrow().id();
        AuthenticatedUser principal = new AuthenticatedUser(userId, "avatar@ksu.edu.sa", Role.STUDENT);

        // 1. Upload first PNG avatar
        MockMultipartFile firstFile = new MockMultipartFile("avatar", "photo.png", "image/png", VALID_PNG);
        var uploadRes = controller.uploadAvatar(principal, firstFile);
        assertEquals(200, uploadRes.getStatusCode().value());

        var body1 = uploadRes.getBody().getData();
        assertNotNull(body1.avatarUrl());
        assertTrue(body1.avatarUrl().startsWith("https://test-project.supabase.co/storage/v1/object/public/avatars/" + userId + "/avatar-"));
        assertTrue(body1.avatarUrl().contains(".png?v="));
        assertEquals(body1.avatarUrl(), body1.user().avatarUrl());
        assertNotNull(body1.user().avatarUpdatedAt());
        assertEquals(1, uploadedUrls.size());
        assertTrue(deletedUrls.isEmpty());

        // 2. Updating display name preserves avatarUrl
        var profileRes = controller.updateProfile(principal, new UpdateProfileRequest("Updated Name"));
        assertEquals("Updated Name", profileRes.getBody().getData().fullName());
        assertEquals(body1.avatarUrl(), profileRes.getBody().getData().avatarUrl());
        assertEquals(body1.avatarUrl(), authService.getMe(userId).avatarUrl());

        // 3. Upload second JPEG avatar -> deletes old object from Supabase Storage
        Thread.sleep(5);
        MockMultipartFile secondFile = new MockMultipartFile("avatar", "photo2.jpg", "image/jpeg", VALID_JPEG);
        var secondRes = controller.uploadAvatar(principal, secondFile);
        var body2 = secondRes.getBody().getData();
        assertNotNull(body2.avatarUrl());
        assertNotEquals(body1.avatarUrl(), body2.avatarUrl());
        assertEquals(2, uploadedUrls.size());
        assertEquals(1, deletedUrls.size());
        assertTrue(deletedUrls.get(0).endsWith(".png"));

        // 4. Remove avatar -> clears columns and deletes object from Supabase Storage
        var removeRes = controller.removeAvatar(principal);
        assertNull(removeRes.getBody().getData().avatarUrl());
        assertNull(removeRes.getBody().getData().avatarUpdatedAt());
        assertNull(authService.getMe(userId).avatarUrl());
        assertEquals(2, deletedUrls.size());
        assertTrue(deletedUrls.get(1).endsWith(".jpg"));
    }

    @Test
    void rejectsOversizedOrInvalidTypeUploads() {
        authService.register(new RegisterRequest("Student Two", "avatar2@ksu.edu.sa", "Pass1234!"));
        Long userId = userStore.findByEmail("avatar2@ksu.edu.sa").orElseThrow().id();
        AuthenticatedUser principal = new AuthenticatedUser(userId, "avatar2@ksu.edu.sa", Role.STUDENT);

        MockMultipartFile wrongType = new MockMultipartFile("avatar", "doc.pdf", "application/pdf", "%PDF-1.4".getBytes());
        assertThrows(BadRequestException.class, () -> controller.uploadAvatar(principal, wrongType));

        MockMultipartFile spoofedPng = new MockMultipartFile("avatar", "fake.png", "image/png", "not-a-png".getBytes());
        assertThrows(BadRequestException.class, () -> controller.uploadAvatar(principal, spoofedPng));

        byte[] oversized = new byte[(int) AvatarStorageService.MAX_AVATAR_BYTES + 1];
        System.arraycopy(VALID_PNG, 0, oversized, 0, VALID_PNG.length);
        MockMultipartFile tooBig = new MockMultipartFile("avatar", "big.png", "image/png", oversized);
        assertThrows(BadRequestException.class, () -> controller.uploadAvatar(principal, tooBig));
    }
}
