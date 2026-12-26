package com.studygenie.backend.controller.v1;

import com.studygenie.backend.dto.ApiResponse;
import com.studygenie.backend.dto.auth.ChangePasswordRequest;
import com.studygenie.backend.dto.auth.PublicUserProfileResponse;
import com.studygenie.backend.dto.auth.UpdateProfileRequest;
import com.studygenie.backend.dto.auth.UserSummary;
import com.studygenie.backend.dto.gamification.Badge;
import com.studygenie.backend.dto.gamification.GamificationProfile;
import com.studygenie.backend.dto.settings.AvailabilityBlockDto;
import com.studygenie.backend.dto.settings.UpdateUserSettingsRequest;
import com.studygenie.backend.dto.settings.UserSettingsResponse;
import com.studygenie.backend.entity.enums.AccountStatus;
import com.studygenie.backend.exception.ResourceNotFoundException;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.service.auth.AuthService;
import com.studygenie.backend.service.auth.AvatarStorageService;
import com.studygenie.backend.service.auth.UserAccount;
import com.studygenie.backend.service.auth.UserAccountStore;
import com.studygenie.backend.service.gamification.ActivityService;
import com.studygenie.backend.service.port.GamificationStore;
import com.studygenie.backend.service.settings.UserSettingsService;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.time.Instant;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/users")
public class UserProfileController {

    public record AvatarUploadResponse(String avatarUrl, UserSummary user) {}

    private final AuthService authService;
    private final AvatarStorageService avatarStorageService;
    private final UserAccountStore userAccountStore;
    private final GamificationStore gamificationStore;
    private final ActivityService activityService;

    @Autowired(required = false)
    private com.studygenie.backend.repository.StudentRepository studentRepository;
    @Autowired(required = false)
    private com.studygenie.backend.repository.CollegeRepository collegeRepository;
    @Autowired(required = false)
    private UserSettingsService userSettingsService;

    public UserProfileController(AuthService authService, AvatarStorageService avatarStorageService) {
        this(authService, avatarStorageService, null, null, null);
    }

    @Autowired
    public UserProfileController(
            AuthService authService,
            AvatarStorageService avatarStorageService,
            @Autowired(required = false) UserAccountStore userAccountStore,
            @Autowired(required = false) GamificationStore gamificationStore,
            @Autowired(required = false) ActivityService activityService) {
        this.authService = authService;
        this.avatarStorageService = avatarStorageService;
        this.userAccountStore = userAccountStore;
        this.gamificationStore = gamificationStore;
        this.activityService = activityService;
    }

    @GetMapping("/{id}/public")
    public ResponseEntity<ApiResponse<PublicUserProfileResponse>> getPublicProfile(
            @AuthenticationPrincipal AuthenticatedUser caller,
            @PathVariable Long id) {
        if (caller == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        if (userAccountStore == null) {
            throw new ResourceNotFoundException("User not found");
        }
        UserAccount target = userAccountStore.findById(id)
                .filter(u -> u.status() == AccountStatus.ACTIVE)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));

        GamificationProfile gp = activityService != null
                ? activityService.getProfile(id)
                : (gamificationStore != null ? gamificationStore.getProfile(id) : GamificationProfile.empty(id));
        int rank = gamificationStore != null ? gamificationStore.getLeaderboardRank(id) : 0;
        List<Badge> badges = gp.unlockedBadges() != null ? gp.unlockedBadges() : List.of();

        PublicUserProfileResponse response = new PublicUserProfileResponse(
                target.id(),
                target.fullName(),
                target.avatarUrl(),
                target.universityName(),
                target.college(),
                gp.currentLevel(),
                gp.currentXp(),
                rank,
                gp.currentStreakDays(),
                badges.size(),
                badges
        );
        return ResponseEntity.ok(ApiResponse.ok(response));
    }

    @PatchMapping("/me/profile")
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<ApiResponse<UserSummary>> updateProfile(
            @AuthenticationPrincipal AuthenticatedUser user,
            @Valid @RequestBody UpdateProfileRequest request) {
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        authService.updateProfile(user.id(), request);
        if (studentRepository != null) {
            studentRepository.findById(user.id()).ifPresent(student -> {
                boolean changed = false;
                if (request.collegeId() != null && collegeRepository != null) {
                    var col = collegeRepository.findById(request.collegeId())
                            .orElseThrow(() -> new ResourceNotFoundException("College not found"));
                    if (student.getUniversity() != null && col.getUniversity() != null
                            && !col.getUniversity().getId().equals(student.getUniversity().getId())) {
                        throw new com.studygenie.backend.exception.BadRequestException("Selected college does not belong to your university");
                    }
                    student.setCollegeRef(col);
                    student.setCollege(col.getName());
                    changed = true;
                }
                if (request.department() != null) {
                    String trimmed = request.department().trim();
                    student.setDepartment(trimmed.isEmpty() ? null : trimmed);
                    changed = true;
                }
                if (request.showInCommunityLists() != null) {
                    student.setShowInCommunityLists(request.showInCommunityLists());
                    changed = true;
                }
                if (changed) {
                    studentRepository.save(student);
                }
            });
        }
        return ResponseEntity.ok(ApiResponse.ok(authService.getMe(user.id())));
    }

    @PatchMapping("/me/privacy")
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<ApiResponse<UserSummary>> updatePrivacy(
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody Map<String, Boolean> body) {
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        if (studentRepository != null && body != null && body.containsKey("showInCommunityLists")) {
            studentRepository.findById(user.id()).ifPresent(student -> {
                student.setShowInCommunityLists(Boolean.TRUE.equals(body.get("showInCommunityLists")));
                studentRepository.save(student);
            });
        }
        return ResponseEntity.ok(ApiResponse.ok(authService.getMe(user.id())));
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

    @PostMapping("/me/logout-all")
    public ResponseEntity<ApiResponse<Map<String, Object>>> logoutAllDevices(
            @AuthenticationPrincipal AuthenticatedUser user) {
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        int revoked = authService.logoutAllDevices(user.id());
        return ResponseEntity.ok(ApiResponse.ok(Map.of(
                "revokedSessions", revoked,
                "scope", "refresh_tokens_only"
        )));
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

    @GetMapping("/me/settings")
    public ResponseEntity<ApiResponse<UserSettingsResponse>> getSettings(
            @AuthenticationPrincipal AuthenticatedUser user) {
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        if (userSettingsService == null) {
            throw new ResourceNotFoundException("Settings service unavailable");
        }
        return ResponseEntity.ok(ApiResponse.ok(userSettingsService.getSettings(user.id())));
    }

    @PatchMapping("/me/settings")
    public ResponseEntity<ApiResponse<UserSettingsResponse>> updateSettings(
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody UpdateUserSettingsRequest request) {
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        if (userSettingsService == null) {
            throw new ResourceNotFoundException("Settings service unavailable");
        }
        return ResponseEntity.ok(ApiResponse.ok(userSettingsService.updateSettings(user.id(), request)));
    }

    @PutMapping("/me/availability")
    public ResponseEntity<ApiResponse<List<AvailabilityBlockDto>>> updateAvailability(
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody List<AvailabilityBlockDto> blocks) {
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        if (userSettingsService == null) {
            throw new ResourceNotFoundException("Settings service unavailable");
        }
        return ResponseEntity.ok(ApiResponse.ok(userSettingsService.replaceAvailability(user.id(), blocks)));
    }
}
