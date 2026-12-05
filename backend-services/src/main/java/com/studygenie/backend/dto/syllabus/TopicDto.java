package com.studygenie.backend.dto.syllabus;

import com.fasterxml.jackson.annotation.JsonProperty;

public record TopicDto(
    Long id,
    String chapterTitle,
    Integer orderIndex,
    Double estimatedHours,
    String contentExcerpt,
    String complexity,
    Boolean isCore,
    Integer customMinutes,
    String reviewDataJson,
    Integer slideCount
) {
    public TopicDto(Long id, String chapterTitle, Integer orderIndex, Double estimatedHours) {
        this(id, chapterTitle, orderIndex, estimatedHours, null, "medium", true, null, null, null);
    }

    public TopicDto(Long id, String chapterTitle, Integer orderIndex, Double estimatedHours, String contentExcerpt) {
        this(id, chapterTitle, orderIndex, estimatedHours, contentExcerpt, "medium", true, null, null, null);
    }

    public TopicDto(
            Long id,
            String chapterTitle,
            Integer orderIndex,
            Double estimatedHours,
            String contentExcerpt,
            String complexity,
            Boolean isCore,
            Integer customMinutes,
            String reviewDataJson
    ) {
        this(id, chapterTitle, orderIndex, estimatedHours, contentExcerpt, complexity, isCore, customMinutes, reviewDataJson, null);
    }

    @JsonProperty("title")
    public String getTitle() {
        return chapterTitle;
    }

    @JsonProperty("weekNumber")
    public Integer getWeekNumber() {
        return orderIndex;
    }

    @JsonProperty("name")
    public String getName() {
        return chapterTitle;
    }

    @JsonProperty("title")
    public String title() {
        return chapterTitle;
    }

    @JsonProperty("weekNumber")
    public Integer weekNumber() {
        return orderIndex;
    }
}
