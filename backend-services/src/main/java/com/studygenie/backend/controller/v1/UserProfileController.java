package com.studygenie.backend.controller.v1;

import com.studygenie.backend.dto.ApiResponse;
import com.studygenie.backend.dto.auth.ChangePasswordRequest;
import com.studygenie.backend.dto.auth.UpdateProfileRequest;
import com.studygenie.backend.dto.auth.UserSummary;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.service.auth.AuthService;
import com.studygenie.backend.service.auth.AvatarStorageService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.time.Instant;
import java.util.Map;

@RestController
@RequestMapping("/api/users")
public class UserProfileController {

    public record AvatarUploadResponse(String avatarUrl, UserSummary user) {}

    private final AuthService authService;
    private final AvatarStorageService avatarStorageService;

    public UserProfileController(AuthService authService, AvatarStorageService avatarStorageService) {
        this.authService = authService;
        this.avatarStorageService = avatarStorageService;
    }

    @PatchMapping("/me/profile")
    public ResponseEntity<ApiResponse<UserSummary>> updateProfile(
            @AuthenticationPrincipal AuthenticatedUser user,
            @Valid @RequestBody UpdateProfileRequest request) {
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        UserSummary updated = authService.updateProfile(user.id(), request);
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @PostMapping(value = "/me/avatar", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ApiResponse<AvatarUploadResponse>> uploadAvatar(
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestParam("avatar") MultipartFile file) {
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        String previousPath = authService.getAvatarPath(user.id());
        AvatarStorageService.StoredAvatar stored = avatarStorageService.storeAvatar(user.id(), file);
        Instant now = Instant.now();
        String cacheBustedUrl = stored.publicUrl() + "?v=" + now.toEpochMilli();
        UserSummary updated = authService.updateAvatar(user.id(), cacheBustedUrl, stored.objectPath(), now);
        if (previousPath != null && !previousPath.equals(stored.objectPath())) {
            avatarStorageService.deleteAvatar(previousPath);
        }
        return ResponseEntity.ok(ApiResponse.ok(new AvatarUploadResponse(cacheBustedUrl, updated)));
    }

    @DeleteMapping("/me/avatar")
    public ResponseEntity<ApiResponse<UserSummary>> removeAvatar(
            @AuthenticationPrincipal AuthenticatedUser user) {
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        String previousPath = authService.getAvatarPath(user.id());
        UserSummary updated = authService.updateAvatar(user.id(), null, null, null);
        if (previousPath != null) {
            avatarStorageService.deleteAvatar(previousPath);
        }
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @GetMapping("/avatars/{userId}/{filename}")
    public ResponseEntity<byte[]> getLocalAvatar(
            @PathVariable Long userId,
            @PathVariable String filename) {
        byte[] bytes = avatarStorageService.loadLocalAvatar(userId, filename);
        if (bytes == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(avatarStorageService.detectMediaType(filename)))
                .body(bytes);
    }

    @PostMapping("/me/password")
    public ResponseEntity<ApiResponse<Map<String, Boolean>>> changePassword(
            @AuthenticationPrincipal AuthenticatedUser user,
            @Valid @RequestBody ChangePasswordRequest request) {
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        authService.changePassword(user.id(), request);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("success", true)));
    }

    @PutMapping("/me/timezone")
    public ResponseEntity<ApiResponse<UserSummary>> updateTimezone(
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody Map<String, String> body) {
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        String timezone = body != null ? body.get("timezone") : null;
        UserSummary updated = authService.updateTimezone(user.id(), timezone);
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }
}
