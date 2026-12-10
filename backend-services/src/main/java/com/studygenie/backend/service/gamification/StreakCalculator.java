package com.studygenie.backend.service.gamification;

import com.studygenie.backend.enums.StreakState;

import java.time.LocalDate;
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
            int daysUntilLost
    ) {
        public boolean streakAtRisk() {
            return streakState == StreakState.HOURGLASS;
        }
    }

    public static StreakSnapshot evaluate(Collection<LocalDate> studyDates, LocalDate localToday, int maxGapDays) {
        int safeMaxGap = Math.max(1, maxGapDays);
        if (studyDates == null || studyDates.isEmpty()) {
            return new StreakSnapshot(0, 0, null, false, StreakState.NONE, 0);
        }

        List<LocalDate> sorted = studyDates.stream()
                .filter(java.util.Objects::nonNull)
                .distinct()
                .sorted()
                .toList();

        if (sorted.isEmpty()) {
            return new StreakSnapshot(0, 0, null, false, StreakState.NONE, 0);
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
        long gapFromLast = Math.max(0L, ChronoUnit.DAYS.between(lastStudyDate, localToday));

        if (gapFromLast > safeMaxGap) {
            return new StreakSnapshot(0, longest, lastStudyDate, false, StreakState.LOST, 0);
        }

        boolean studiedToday = (gapFromLast == 0L);
        if (safeMaxGap >= 2 && gapFromLast == safeMaxGap) {
            return new StreakSnapshot(chainLen, longest, lastStudyDate, false, StreakState.HOURGLASS, 0);
        }

        int daysUntilLost = (int) Math.max(0L, safeMaxGap - gapFromLast);
        return new StreakSnapshot(chainLen, longest, lastStudyDate, studiedToday, StreakState.NORMAL, daysUntilLost);
    }
}
