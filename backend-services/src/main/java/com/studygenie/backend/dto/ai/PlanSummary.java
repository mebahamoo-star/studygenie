package com.studygenie.backend.dto.ai;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import java.util.List;

@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record PlanSummary(
        String mode,
        int studyDays,
        int capacityMinutes,
        int plannedMinutes,
        int plannedTopics,
        int skippedCount,
        boolean feasible,
        List<String> warnings,
        Boolean archived,
        String courseType,
        Integer practiceTotalAttempts,
        Double practiceAccuracyPct,
        Integer masteredTopicsCount
) {
    public PlanSummary(String mode, int studyDays, int capacityMinutes, int plannedMinutes, int plannedTopics, int skippedCount, boolean feasible, List<String> warnings) {
        this(mode, studyDays, capacityMinutes, plannedMinutes, plannedTopics, skippedCount, feasible, warnings, false, "THEORY", 0, null, 0);
    }

    public PlanSummary(String mode, int studyDays, int capacityMinutes, int plannedMinutes, int plannedTopics, int skippedCount, boolean feasible, List<String> warnings, Boolean archived) {
        this(mode, studyDays, capacityMinutes, plannedMinutes, plannedTopics, skippedCount, feasible, warnings, archived, "THEORY", 0, null, 0);
    }
}
