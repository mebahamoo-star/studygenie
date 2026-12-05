package com.studygenie.backend.dto.ai;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import lombok.*;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

@JsonIgnoreProperties(ignoreUnknown = true)
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class GeneratePlanRequest {
    @JsonAlias("startDate")
    @Builder.Default
    private LocalDate startDate = LocalDate.now();

    @JsonAlias("examDate")
    @Builder.Default
    private LocalDate examDate = LocalDate.now().plusWeeks(2);

    @Builder.Default
    private List<TopicPlanInput> topics = new ArrayList<>();

    @JsonAlias("dailyHours")
    @Builder.Default
    private double dailyHours = 2.0;

    @JsonAlias({"restWeekdays", "restDays", "rest_days"})
    @Builder.Default
    private List<Integer> restWeekdays = List.of(4);

    @Builder.Default
    private String mode = "NORMAL";

    @JsonAlias({"bufferDaysBeforeExam", "bufferDays", "buffer_days"})
    @Builder.Default
    private int bufferDaysBeforeExam = 1;

    @JsonAlias("reviewRatio")
    @Builder.Default
    private double reviewRatio = 0.15;

    @com.fasterxml.jackson.annotation.JsonProperty("course_difficulty")
    @JsonAlias({"course_difficulty", "courseDifficulty", "difficulty"})
    private String courseDifficulty;

    @com.fasterxml.jackson.annotation.JsonProperty("course_id")
    @JsonAlias({"course_id", "courseId"})
    private Long courseId;

    @com.fasterxml.jackson.annotation.JsonProperty("weekday_hours")
    @JsonAlias({"weekday_hours", "weekdayHours"})
    private java.util.Map<Integer, Double> weekdayHours;

    @com.fasterxml.jackson.annotation.JsonProperty("completed_today_minutes")
    @JsonAlias({"completed_today_minutes", "completedTodayMinutes"})
    private Integer completedTodayMinutes;

    @com.fasterxml.jackson.annotation.JsonProperty("prioritize_hard_topics")
    @JsonAlias({"prioritize_hard_topics", "prioritizeHardTopics"})
    @Builder.Default
    private Boolean prioritizeHardTopics = false;

    @com.fasterxml.jackson.annotation.JsonProperty("course_type")
    @JsonAlias({"course_type", "courseType"})
    @Builder.Default
    private String courseType = "THEORY";

    @com.fasterxml.jackson.annotation.JsonProperty("existing_load_by_date")
    @JsonAlias({"existing_load_by_date", "existingLoadByDate"})
    private java.util.Map<String, Integer> existingLoadByDate;

    @com.fasterxml.jackson.annotation.JsonProperty("practice_files")
    @JsonAlias({"practice_files", "practiceFiles"})
    @Builder.Default
    private List<PracticeFilePlanInput> practiceFiles = new ArrayList<>();

    public GeneratePlanRequest(LocalDate startDate, LocalDate examDate, List<TopicPlanInput> topics,
                               double dailyHours, List<Integer> restWeekdays, String mode,
                               int bufferDaysBeforeExam, double reviewRatio) {
        this(startDate, examDate, topics, dailyHours, restWeekdays, mode, bufferDaysBeforeExam, reviewRatio, null, null, null, null, false, "THEORY", null, new ArrayList<>());
    }

    public GeneratePlanRequest(LocalDate startDate, LocalDate examDate, List<TopicPlanInput> topics,
                               double dailyHours, List<Integer> restWeekdays, String mode,
                               int bufferDaysBeforeExam, double reviewRatio, String courseDifficulty) {
        this(startDate, examDate, topics, dailyHours, restWeekdays, mode, bufferDaysBeforeExam, reviewRatio, courseDifficulty, null, null, null, false, "THEORY", null, new ArrayList<>());
    }

    public GeneratePlanRequest(LocalDate startDate, LocalDate examDate, List<TopicPlanInput> topics,
                               double dailyHours, List<Integer> restWeekdays, String mode,
                               int bufferDaysBeforeExam, double reviewRatio, String courseDifficulty, Long courseId) {
        this(startDate, examDate, topics, dailyHours, restWeekdays, mode, bufferDaysBeforeExam, reviewRatio, courseDifficulty, courseId, null, null, false, "THEORY", null, new ArrayList<>());
    }

    public GeneratePlanRequest(LocalDate startDate, LocalDate examDate, List<TopicPlanInput> topics,
                               double dailyHours, List<Integer> restWeekdays, String mode,
                               int bufferDaysBeforeExam, double reviewRatio, String courseDifficulty, Long courseId,
                               java.util.Map<Integer, Double> weekdayHours) {
        this(startDate, examDate, topics, dailyHours, restWeekdays, mode, bufferDaysBeforeExam, reviewRatio, courseDifficulty, courseId, weekdayHours, null, false, "THEORY", null, new ArrayList<>());
    }

    // Record-style accessors for backward compatibility
    public LocalDate startDate() {
        return startDate != null ? startDate : LocalDate.now();
    }

    public LocalDate examDate() {
        return examDate != null ? examDate : LocalDate.now().plusWeeks(2);
    }

    public List<TopicPlanInput> topics() {
        return topics != null ? topics : new ArrayList<>();
    }

    public double dailyHours() {
        return (dailyHours >= 0.25 && dailyHours <= 8.0) ? dailyHours : 2.0;
    }

    public List<Integer> restWeekdays() {
        return restWeekdays != null ? restWeekdays : List.of(4);
    }

    public String mode() {
        return mode != null && !mode.isBlank() ? mode : "NORMAL";
    }

    public int bufferDaysBeforeExam() {
        return bufferDaysBeforeExam >= 0 ? bufferDaysBeforeExam : 1;
    }

    public double reviewRatio() {
        return (reviewRatio >= 0.0 && reviewRatio <= 0.4) ? reviewRatio : 0.15;
    }
}
