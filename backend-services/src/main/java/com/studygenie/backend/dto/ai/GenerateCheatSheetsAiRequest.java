package com.studygenie.backend.dto.ai;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import lombok.*;

import java.util.List;
import java.util.Map;

@JsonIgnoreProperties(ignoreUnknown = true)
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class GenerateCheatSheetsAiRequest {
    private String courseName;
    private String courseType;
    private String chapterTitle;
    private String language;
    private List<String> tableTypes;
    private List<TopicInputItem> topics;

    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    @Getter
    @Setter
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class TopicInputItem {
        private String id;
        private String title;
        private String contentExcerpt;
        private List<String> keyPoints;
        private List<Map<String, String>> keyTerms;
    }
}
