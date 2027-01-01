package com.studygenie.backend.dto.ai;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;

import java.util.List;

@JsonIgnoreProperties(ignoreUnknown = true)
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record ExtractMaterialTextAiResponse(
        List<String> chunks,
        List<ChunkItem> chunkItems,
        int totalChars,
        Integer pages,
        Integer ocrPages
) {
    public ExtractMaterialTextAiResponse(List<String> chunks, int totalChars) {
        this(chunks, List.of(), totalChars, 1, 0);
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    public record ChunkItem(
            int chunkIndex,
            int pageNumber,
            String text
    ) {}
}
