package com.studygenie.backend.dto.gamification;

import java.time.Instant;
import java.util.List;

public record BadgeCategoryProgress(
        String category,
        String title,
        String unit,
        int currentValue,
        int currentLevel,
        String currentTier,
        Integer nextTarget,
        Integer nextLevel,
        String nextTier,
        List<BadgeLevelItem> levels
) {
    public record BadgeLevelItem(
            String badgeId,
            int level,
            String tier,
            String name,
            String description,
            int threshold,
            boolean unlocked,
            Instant unlockedAt
    ) {}
}
