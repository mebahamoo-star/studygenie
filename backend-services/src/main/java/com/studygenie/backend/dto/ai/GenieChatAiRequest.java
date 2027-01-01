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
public class GenieChatAiRequest {
    private Long courseId;
    private String courseName;
    private String courseType;
    private String question;
    private String focusTopicId;
    private List<TopicContextItem> topics;
    private List<MaterialChunkItem> materialChunks;

    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    @Getter
    @Setter
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class TopicContextItem {
        private String id;
        private Integer chapterNumber;
        private String title;
        private String parentTitle;
        private List<String> subtopics;
        private String contentExcerpt;
        private List<String> keyPoints;
        private List<Map<String, String>> keyTerms;
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    @Getter
    @Setter
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class MaterialChunkItem {
        private String sourceType;
        private String sourceTitle;
        private List<String> topicIds;
        private String text;
    }
}
