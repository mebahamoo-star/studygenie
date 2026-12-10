package com.studygenie.backend.dto.gamification;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.studygenie.backend.enums.ActionType;
import com.studygenie.backend.enums.StreakState;

import java.time.Instant;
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
        boolean streakAtRisk,
        StreakState streakState,
        Instant expiresAt
) {
    public GamificationProfile {
        unlockedBadges = List.copyOf(unlockedBadges != null ? unlockedBadges : List.of());
        dailyXp = Map.copyOf(dailyXp != null ? dailyXp : Map.of());
        processedEventIds = Set.copyOf(processedEventIds != null ? processedEventIds : Set.of());
        streakState = streakState != null ? streakState : StreakState.NONE;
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
                lastActiveDate, unlockedBadges, dailyXp, processedEventIds, false, false,
                currentStreakDays > 0 ? StreakState.NORMAL : StreakState.NONE, null);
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
            Set<String> processedEventIds,
            boolean studiedToday,
            boolean streakAtRisk
    ) {
        this(userId, displayName, currentXp, currentLevel, currentStreakDays, longestStreakDays,
                lastActiveDate, unlockedBadges, dailyXp, processedEventIds, studiedToday, streakAtRisk,
                streakAtRisk ? StreakState.HOURGLASS : (currentStreakDays > 0 ? StreakState.NORMAL : StreakState.NONE),
                null);
    }

    @JsonProperty("lastStudyDate")
    public LocalDate lastStudyDate() {
        return lastActiveDate;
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
                false,
                StreakState.NONE,
                null
        );
    }
}
