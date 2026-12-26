package com.studygenie.backend.dto.feedback;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PendingExamCheckinDto {
    private Long examId;
    private Long courseId;
    private String courseName;
    private String courseCode;
    private String examType;
    private LocalDate examDate;

    @Builder.Default
    private List<TopicItem> topics = new ArrayList<>();

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class TopicItem {
        private Long id;
        private String title;
        private Integer estimatedMinutes;
    }
}
