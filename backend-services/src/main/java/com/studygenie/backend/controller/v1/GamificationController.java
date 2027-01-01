package com.studygenie.backend.controller.v1;

import com.studygenie.backend.dto.ApiResponse;
import com.studygenie.backend.dto.gamification.GamificationProfile;
import com.studygenie.backend.dto.gamification.GamificationSyncRequest;
import com.studygenie.backend.dto.gamification.LeaderboardEntry;
import com.studygenie.backend.enums.ActionType;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.service.gamification.ActivityService;
import com.studygenie.backend.service.gamification.LevelCalculator;
import com.studygenie.backend.service.port.GamificationStore;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;

import java.util.EnumSet;
import java.util.List;
import java.util.Set;

@RestController
@RequestMapping("/api/v1/gamification")
@Tag(name = "Gamification V1", description = "Gamification API for XP, Levels, and Badges")
@SecurityRequirement(name = "bearerAuth")
public class GamificationController {

    private static final Set<ActionType> CLIENT_ALLOWED_ACTIVITIES = EnumSet.of(
            ActionType.POMODORO_COMPLETED,
            ActionType.PRACTICE_LOGGED,
            ActionType.DAILY_LOGIN
    );

    private final GamificationStore store;
    private final ApplicationEventPublisher publisher;
    private final LevelCalculator levelCalculator;
    private final ActivityService activityService;

    @Autowired
    public GamificationController(
            GamificationStore store,
            ApplicationEventPublisher publisher,
            LevelCalculator levelCalculator,
            @Autowired(required = false) ActivityService activityService) {
        this.store = store;
        this.publisher = publisher;
        this.levelCalculator = levelCalculator;
        this.activityService = activityService;
    }

    public GamificationController(GamificationStore store, ApplicationEventPublisher publisher, LevelCalculator levelCalculator) {
        this(store, publisher, levelCalculator, null);
    }

    public record ActivityRequest(ActionType actionType, String eventId) {}

    @Operation(summary = "Get User Profile", description = "Fetches the current user's gamification profile")
    @GetMapping("/profile")
    public ResponseEntity<ApiResponse<GamificationProfile>> getProfile() {
        Long userId = getUserId();
        GamificationProfile profile = activityService != null
                ? activityService.getProfile(userId)
                : store.getProfile(userId);
        return ResponseEntity.ok(ApiResponse.ok("Gamification profile retrieved", profile));
    }

    @Operation(summary = "Record Study Activity", description = "Records a qualifying study activity (e.g., Pomodoro completion) and updates streak & XP")
    @PostMapping("/activity")
    public ResponseEntity<ApiResponse<GamificationProfile>> recordActivity(@RequestBody ActivityRequest request) {
        if (request == null || request.actionType() == null || !CLIENT_ALLOWED_ACTIVITIES.contains(request.actionType())) {
            throw new BadRequestException("Unsupported activity type");
        }
        if (activityService == null) {
            throw new IllegalStateException("ActivityService is not configured");
        }
        Long userId = getUserId();
        GamificationProfile profile = activityService.recordActivity(
                userId,
                request.actionType(),
                request.eventId(),
                1,
                null
        );
        return ResponseEntity.ok(ApiResponse.ok("Activity recorded", profile));
    }

    @Operation(summary = "Sync Gamification Progress", description = "One-time migration for initial client XP; client streak is ignored")
    @PostMapping("/sync")
    public ResponseEntity<ApiResponse<GamificationProfile>> syncProgress(@RequestBody GamificationSyncRequest request) {
        Long userId = getUserId();
        GamificationProfile profile = store.update(userId, current -> {
            int reqPoints = (request != null && request.points() != null) ? Math.max(0, request.points()) : 0;
            // One-time XP migration only when backend has 0 XP; client can never raise streak
            int newPoints = (current.currentXp() == 0 && reqPoints > 0) ? reqPoints : current.currentXp();
            if (newPoints == current.currentXp()) {
                return current;
            }
            return new GamificationProfile(
                    current.userId(),
                    current.displayName(),
                    newPoints,
                    levelCalculator.calculateLevel(newPoints),
                    current.currentStreakDays(),
                    current.longestStreakDays(),
                    current.lastActiveDate(),
                    current.unlockedBadges(),
                    current.dailyXp(),
                    current.processedEventIds(),
                    current.studiedToday(),
                    current.streakAtRisk()
            );
        });
        GamificationProfile effective = activityService != null
                ? activityService.getProfile(userId)
                : profile;
        return ResponseEntity.ok(ApiResponse.ok("Gamification progress synced successfully", effective));
    }

    @Operation(summary = "Get Leaderboard", description = "Fetches the top 10 users by XP")
    @GetMapping("/leaderboard")
    public ResponseEntity<ApiResponse<List<LeaderboardEntry>>> getLeaderboard() {
        List<LeaderboardEntry> leaderboard = store.getTop10();
        return ResponseEntity.ok(ApiResponse.ok("Leaderboard retrieved", leaderboard));
    }

private Long getUserId() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null) {
            if (auth.getPrincipal() instanceof AuthenticatedUser user) {
                return user.id();
            }
            // Fallback for @WithMockUser tests
            try { return Long.valueOf(auth.getName()); } catch (NumberFormatException ignored) {}
        }
        throw new IllegalStateException("User not authenticated");
    }

    private String getUserEmail() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() instanceof AuthenticatedUser user) {
            return user.email();
        }
        return "Unknown";
    }
}

