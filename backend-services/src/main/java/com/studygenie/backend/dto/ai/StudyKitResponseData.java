package com.studygenie.backend.dto.ai;
import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import java.util.List;

@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record StudyKitResponseData(
        List<TopicKit> topics,
        List<FailedTopic> failedTopics,
        ResponseMeta meta,
        @JsonProperty("quiz_title")
        @JsonAlias({"quiz_title", "quizTitle"})
        String quizTitle
) {
    public StudyKitResponseData(List<TopicKit> topics, List<FailedTopic> failedTopics, ResponseMeta meta) {
        this(topics, failedTopics, meta, null);
    }
}
