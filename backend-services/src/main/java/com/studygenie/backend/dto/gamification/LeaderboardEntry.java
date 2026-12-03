package com.studygenie.backend.dto.gamification;

public record LeaderboardEntry(
        String displayName,
        int xp,
        int level,
        String avatarUrl
) {
    public LeaderboardEntry(String displayName, int xp, int level) {
        this(displayName, xp, level, null);
    }
}
