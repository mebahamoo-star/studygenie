package com.studygenie.backend.dto.auth;

import com.studygenie.backend.dto.gamification.Badge;
import java.util.List;

/**
 * Strictly public-facing user profile DTO.
 * Never includes private fields such as email, password, activity history, courses, files, or settings.
 */
public record PublicUserProfileResponse(
        Long id,
        String displayName,
        String avatarUrl,
        String universityName,
        String college,
        int level,
        int totalXp,
        int leaderboardRank,
        int dayStreak,
        int badgeCount,
        List<Badge> badges
) {
}
