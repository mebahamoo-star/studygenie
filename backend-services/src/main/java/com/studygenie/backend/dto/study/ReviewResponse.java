package com.studygenie.backend.dto.study;

import com.studygenie.backend.dto.gamification.Badge;

import java.util.List;

public record ReviewResponse(
        int reviewed,
        int counted,
        int againCount,
        int hardCount,
        int goodCount,
        int easyCount,
        List<CardSchedule> updatedSchedules,
        int xpEarned,
        int dailyFlashcardXp,
        int dailyFlashcardXpLimit,
        boolean dailyLimitReached,
        List<Badge> newlyUnlockedBadges
) {
    public ReviewResponse {
        updatedSchedules = updatedSchedules != null ? updatedSchedules : List.of();
        newlyUnlockedBadges = newlyUnlockedBadges != null ? newlyUnlockedBadges : List.of();
    }

    public ReviewResponse(
            int reviewed,
            int counted,
            int againCount,
            int hardCount,
            int goodCount,
            int easyCount,
            List<CardSchedule> updatedSchedules
    ) {
        this(reviewed, counted, againCount, hardCount, goodCount, easyCount, updatedSchedules,
                0, 0, 300, false, List.of());
    }
}
