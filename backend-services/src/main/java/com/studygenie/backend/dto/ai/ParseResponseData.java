package com.studygenie.backend.dto.ai;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import java.util.List;

@JsonIgnoreProperties(ignoreUnknown = true)
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record ParseResponseData(
        @JsonAlias({"course_title", "courseTitle"})
        String courseTitle,
        String language,
        List<TopicItem> topics,
        List<FlashcardDto> flashcards,
        double totalEstimatedHours,
        List<String> warnings,
        String extractionMethod,
        int pages,
        int charsExtracted,
        String inputSha256,
        ResponseMeta meta,
        @JsonAlias({"suggested_course_type", "suggestedCourseType"})
        String suggestedCourseType,
        @JsonAlias({"file_stored", "fileStored"})
        Boolean fileStored,
        List<DocumentChunkItem> chunks,
        @JsonAlias({"ocr_pages", "ocrPages"})
        Integer ocrPages
) {
    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    public record DocumentChunkItem(
            int chunkIndex,
            int pageNumber,
            String text
    ) {}

    public ParseResponseData(
            String courseTitle,
            String language,
            List<TopicItem> topics,
            List<FlashcardDto> flashcards,
            double totalEstimatedHours,
            List<String> warnings,
            String extractionMethod,
            int pages,
            int charsExtracted,
            String inputSha256,
            ResponseMeta meta,
            String suggestedCourseType,
            Boolean fileStored
    ) {
        this(courseTitle, language, topics, flashcards, totalEstimatedHours, warnings, extractionMethod, pages, charsExtracted, inputSha256, meta, suggestedCourseType, fileStored, List.of(), 0);
    }
    public ParseResponseData(
            String courseTitle,
            String language,
            List<TopicItem> topics,
            double totalEstimatedHours,
            List<String> warnings,
            String extractionMethod,
            int pages,
            int charsExtracted,
            String inputSha256,
            ResponseMeta meta
    ) {
        this(courseTitle, language, topics, List.of(), totalEstimatedHours, warnings, extractionMethod, pages, charsExtracted, inputSha256, meta, "THEORY", null);
    }

    public ParseResponseData(
            String courseTitle,
            String language,
            List<TopicItem> topics,
            List<FlashcardDto> flashcards,
            double totalEstimatedHours,
            List<String> warnings,
            String extractionMethod,
            int pages,
            int charsExtracted,
            String inputSha256,
            ResponseMeta meta
    ) {
        this(courseTitle, language, topics, flashcards, totalEstimatedHours, warnings, extractionMethod, pages, charsExtracted, inputSha256, meta, "THEORY", null);
    }

    public ParseResponseData(
            String courseTitle,
            String language,
            List<TopicItem> topics,
            List<FlashcardDto> flashcards,
            double totalEstimatedHours,
            List<String> warnings,
            String extractionMethod,
            int pages,
            int charsExtracted,
            String inputSha256,
            ResponseMeta meta,
            String suggestedCourseType
    ) {
        this(courseTitle, language, topics, flashcards, totalEstimatedHours, warnings, extractionMethod, pages, charsExtracted, inputSha256, meta, suggestedCourseType, null);
    }

    public ParseResponseData withFileStored(boolean stored) {
        return new ParseResponseData(
                courseTitle,
                language,
                topics,
                flashcards,
                totalEstimatedHours,
                warnings,
                extractionMethod,
                pages,
                charsExtracted,
                inputSha256,
                meta,
                suggestedCourseType,
                stored,
                chunks,
                ocrPages
        );
    }

    public String getEffectiveCourseTitle() {
        if (courseTitle != null && !courseTitle.isBlank()) return courseTitle;
        return "Course";
    }
}
