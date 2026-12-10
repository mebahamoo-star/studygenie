package com.studygenie.backend.service.port;

import com.studygenie.backend.dto.gamification.GamificationProfile;
import com.studygenie.backend.dto.gamification.LeaderboardEntry;

import java.time.LocalDate;
import java.util.List;
import java.util.function.UnaryOperator;

public interface GamificationStore {
    /**
     * Atomically updates the gamification profile for a user.
     * If the profile does not exist, an empty profile is passed to the update function.
     * 
     * @param userId   The user ID
     * @param function The update function
     * @return The updated profile
     */
    GamificationProfile update(Long userId, UnaryOperator<GamificationProfile> function);

    /**
     * Retrieves the profile, or a default empty profile if none exists.
     * Never returns null.
     */
    GamificationProfile getProfile(Long userId);

    /**
     * Records a distinct local study date for the user.
     */
    default void recordStudyDate(Long userId, LocalDate studyDate) {
    }

    /**
     * Returns all distinct study dates for the user in ascending order.
     */
    default List<LocalDate> getStudyDates(Long userId) {
        GamificationProfile p = getProfile(userId);
        return p.lastActiveDate() != null ? List.of(p.lastActiveDate()) : List.of();
    }

    /**
     * Retrieves the top 10 users by XP, with deterministic tie-breaking.
     */
    List<LeaderboardEntry> getTop10();

    /**
     * Retrieves the 1-based leaderboard rank for a user, or 0 if not ranked.
     */
    default int getLeaderboardRank(Long userId) {
        return 0;
    }
}
