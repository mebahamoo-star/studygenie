package com.studygenie.backend.dto.browse;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.NotNull;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

public record JoinCourseRequest(
    @NotNull(message = "Exam date is required")
    LocalDate examDate,
    Double dailyHours,
    String mode,
    @JsonProperty("selected_topic_ids")
    @JsonAlias({"selectedTopicIds", "selected_topic_ids"})
    List<Long> selectedTopicIds,
    @JsonProperty("rest_weekdays")
    @JsonAlias({"restWeekdays", "restDays", "rest_days"})
    List<Integer> restWeekdays,
    @JsonProperty("weekday_hours")
    @JsonAlias({"weekdayHours", "weekday_hours"})
    Map<Integer, Double> weekdayHours,
    @JsonProperty("clear_weekday_hours")
    @JsonAlias({"clearWeekdayHours", "clear_weekday_hours"})
    Boolean clearWeekdayHours,
    @JsonProperty("prioritize_hard_topics")
    @JsonAlias({"prioritizeHardTopics", "prioritize_hard_topics"})
    Boolean prioritizeHardTopics,
    @JsonProperty("client_today")
    @JsonAlias({"clientToday", "client_today"})
    LocalDate clientToday,
    @JsonProperty("exam_type")
    @JsonAlias({"examType", "exam_type"})
    String examType,
    @JsonProperty("auto_daily_time")
    @JsonAlias({"autoDailyTime", "auto_daily_time"})
    Boolean autoDailyTime,
    @JsonProperty("join_only")
    @JsonAlias({"joinOnly", "join_only"})
    Boolean joinOnly
) {
    public JoinCourseRequest(LocalDate examDate, Double dailyHours, String mode) {
        this(examDate, dailyHours, mode, null, null, null, null, null, null, null, null, null);
    }

    public JoinCourseRequest(LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds) {
        this(examDate, dailyHours, mode, selectedTopicIds, null, null, null, null, null, null, null, null);
    }

    public JoinCourseRequest(LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds, List<Integer> restWeekdays) {
        this(examDate, dailyHours, mode, selectedTopicIds, restWeekdays, null, null, null, null, null, null, null);
    }

    public JoinCourseRequest(LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds, List<Integer> restWeekdays, Map<Integer, Double> weekdayHours) {
        this(examDate, dailyHours, mode, selectedTopicIds, restWeekdays, weekdayHours, null, null, null, null, null, null);
    }

    public JoinCourseRequest(LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds, List<Integer> restWeekdays, Map<Integer, Double> weekdayHours, Boolean clearWeekdayHours) {
        this(examDate, dailyHours, mode, selectedTopicIds, restWeekdays, weekdayHours, clearWeekdayHours, null, null, null, null, null);
    }

    public JoinCourseRequest(LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds, List<Integer> restWeekdays, Map<Integer, Double> weekdayHours, Boolean clearWeekdayHours, Boolean prioritizeHardTopics, LocalDate clientToday, String examType) {
        this(examDate, dailyHours, mode, selectedTopicIds, restWeekdays, weekdayHours, clearWeekdayHours, prioritizeHardTopics, clientToday, examType, null, null);
    }

    public JoinCourseRequest(LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds, List<Integer> restWeekdays, Map<Integer, Double> weekdayHours, Boolean clearWeekdayHours, Boolean prioritizeHardTopics, LocalDate clientToday, String examType, Boolean autoDailyTime) {
        this(examDate, dailyHours, mode, selectedTopicIds, restWeekdays, weekdayHours, clearWeekdayHours, prioritizeHardTopics, clientToday, examType, autoDailyTime, null);
    }
}
