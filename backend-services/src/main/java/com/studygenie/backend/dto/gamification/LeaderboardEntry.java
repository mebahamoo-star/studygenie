package com.studygenie.backend.dto.gamification;

public record LeaderboardEntry(
        Long userId,
        String displayName,
        int xp,
        int level,
        String avatarUrl,
        String universityName,
        String college
) {
    public LeaderboardEntry(Long userId, String displayName, int xp, int level, String avatarUrl) {
        this(userId, displayName, xp, level, avatarUrl, null, null);
    }

    public LeaderboardEntry(String displayName, int xp, int level, String avatarUrl) {
        this(null, displayName, xp, level, avatarUrl, null, null);
    }

    public LeaderboardEntry(String displayName, int xp, int level) {
        this(null, displayName, xp, level, null, null, null);
    }
}
