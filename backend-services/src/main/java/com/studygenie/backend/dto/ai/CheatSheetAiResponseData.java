package com.studygenie.backend.dto.ai;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;

import java.util.List;

@JsonIgnoreProperties(ignoreUnknown = true)
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record CheatSheetAiResponseData(
    List<TableItem> tables,
    ResponseMeta meta
) {
    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    public record RowItem(
        List<String> cells,
        @JsonAlias({"sourceTopicId", "source_topic_id"})
        String sourceTopicId
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    public record TableItem(
        String type,
        String title,
        List<String> columns,
        List<RowItem> rows,
        @JsonAlias({"sourceTopicIds", "source_topic_ids"})
        List<String> sourceTopicIds
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    public record ResponseMeta(
        String model,
        String promptVersion,
        Long durationMs
    ) {}
}
