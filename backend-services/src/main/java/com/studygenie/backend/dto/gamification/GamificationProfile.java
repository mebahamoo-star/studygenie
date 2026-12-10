package com.studygenie.backend.dto.gamification;

import com.studygenie.backend.enums.ActionType;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;

public record GamificationProfile(
        Long userId,
        String displayName,
        int currentXp,
        int currentLevel,
        int currentStreakDays,
        int longestStreakDays,
        LocalDate lastActiveDate,
        List<Badge> unlockedBadges,
        Map<ActionType, Integer> dailyXp,
        Set<String> processedEventIds,
        boolean studiedToday,
        boolean streakAtRisk
) {
    public GamificationProfile {
        unlockedBadges = List.copyOf(unlockedBadges != null ? unlockedBadges : List.of());
        dailyXp = Map.copyOf(dailyXp != null ? dailyXp : Map.of());
        processedEventIds = Set.copyOf(processedEventIds != null ? processedEventIds : Set.of());
    }

    public GamificationProfile(
            Long userId,
            String displayName,
            int currentXp,
            int currentLevel,
            int currentStreakDays,
            int longestStreakDays,
            LocalDate lastActiveDate,
            List<Badge> unlockedBadges,
            Map<ActionType, Integer> dailyXp,
            Set<String> processedEventIds
    ) {
        this(userId, displayName, currentXp, currentLevel, currentStreakDays, longestStreakDays,
                lastActiveDate, unlockedBadges, dailyXp, processedEventIds, false, false);
    }

    public GamificationProfile withEffectiveStreak(LocalDate today) {
        boolean studied = lastActiveDate != null && lastActiveDate.isEqual(today);
        boolean alive = lastActiveDate != null && (studied || lastActiveDate.plusDays(1).isEqual(today));
        int effectiveStreak = alive ? Math.max(0, currentStreakDays) : 0;
        boolean atRisk = effectiveStreak > 0 && !studied;
        return new GamificationProfile(
                userId,
                displayName,
                currentXp,
                currentLevel,
                effectiveStreak,
                longestStreakDays,
                lastActiveDate,
                unlockedBadges,
                dailyXp,
                processedEventIds,
                studied,
                atRisk
        );
    }

    public static GamificationProfile empty(Long userId) {
        return new GamificationProfile(
                userId,
                "User " + userId,
                0,
                1,
                0,
                0,
                null,
                List.of(),
                Map.of(),
                Set.of(),
                false,
                false
        );
    }
}
