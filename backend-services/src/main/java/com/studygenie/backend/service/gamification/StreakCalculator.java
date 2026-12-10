package com.studygenie.backend.service.gamification;

import com.studygenie.backend.enums.StreakState;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.Collection;
import java.util.List;

public final class StreakCalculator {

    private StreakCalculator() {}

    public record StreakSnapshot(
            int currentStreakDays,
            int longestStreakDays,
            LocalDate lastStudyDate,
            boolean studiedToday,
            StreakState streakState,
            Instant expiresAt
    ) {
        public boolean streakAtRisk() {
            return streakState == StreakState.HOURGLASS;
        }
    }

    public static StreakSnapshot evaluate(
            Collection<LocalDate> studyDates,
            Instant now,
            ZoneId zone,
            int maxGapDays,
            int hourglassWindowHours) {
        int safeMaxGap = Math.max(1, maxGapDays);
        int safeWindowHours = Math.max(1, hourglassWindowHours);
        if (studyDates == null || studyDates.isEmpty()) {
            return new StreakSnapshot(0, 0, null, false, StreakState.NONE, null);
        }

        List<LocalDate> sorted = studyDates.stream()
                .filter(java.util.Objects::nonNull)
                .distinct()
                .sorted()
                .toList();

        if (sorted.isEmpty()) {
            return new StreakSnapshot(0, 0, null, false, StreakState.NONE, null);
        }

        int chainLen = 1;
        int longest = 1;
        for (int i = 1; i < sorted.size(); i++) {
            long gap = ChronoUnit.DAYS.between(sorted.get(i - 1), sorted.get(i));
            if (gap <= safeMaxGap) {
                chainLen++;
            } else {
                chainLen = 1;
            }
            longest = Math.max(longest, chainLen);
        }

        LocalDate lastStudyDate = sorted.get(sorted.size() - 1);
        LocalDate localToday = LocalDate.now(Clock.fixed(now, zone));
        Instant deadline = lastStudyDate.plusDays(safeMaxGap + 1L).atStartOfDay(zone).toInstant();

        if (!now.isBefore(deadline)) {
            return new StreakSnapshot(0, longest, lastStudyDate, false, StreakState.LOST, null);
        }

        boolean studiedToday = lastStudyDate.isEqual(localToday);
        if (studiedToday) {
            return new StreakSnapshot(chainLen, longest, lastStudyDate, true, StreakState.NORMAL, null);
        }

        Duration remaining = Duration.between(now, deadline);
        Duration window = Duration.ofHours(safeWindowHours);
        StreakState state = remaining.compareTo(window) <= 0 ? StreakState.HOURGLASS : StreakState.NORMAL;

        return new StreakSnapshot(chainLen, longest, lastStudyDate, false, state, deadline);
    }
}
