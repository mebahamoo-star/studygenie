package com.studygenie.backend.dto.ai;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import java.util.List;

@JsonIgnoreProperties(ignoreUnknown = true)
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record TopicItem(
        int orderIndex,
        @JsonAlias({"chapter_title", "chapterTitle", "title"})
        String chapterTitle,
        @JsonAlias({"category_title", "categoryTitle"})
        String categoryTitle,
        String complexity,
        @JsonAlias({"is_core", "isCore"})
        Boolean isCore,
        double estimatedHours,
        int importance,
        List<Object> subtopics,
        @JsonAlias({"key_points", "keyPoints"})
        List<String> keyPoints,
        @JsonAlias({"key_terms", "keyTerms"})
        List<Object> keyTerms,
        @JsonAlias({"quick_check_question", "quickCheckQuestion"})
        Object quickCheckQuestion,
        String contentExcerpt
) {
    public String getEffectiveTitle() {
        if (categoryTitle != null && !categoryTitle.isBlank()) return categoryTitle.trim();
        if (chapterTitle != null && !chapterTitle.isBlank()) return chapterTitle.trim();
        return "Topic " + orderIndex;
    }

    public String getEffectiveComplexity() {
        if (complexity != null) {
            String c = complexity.trim().toLowerCase();
            if ("light".equals(c) || "medium".equals(c) || "heavy".equals(c)) return c;
        }
        return "medium";
    }

    public boolean getEffectiveIsCore() {
        return isCore != null ? isCore : importance >= 3;
    }
}
