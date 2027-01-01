package com.studygenie.backend.dto.ai;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import java.util.List;

@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record GenerateStudyKitRequest(
    @JsonProperty("course_name")
    @JsonAlias({"course_name", "courseName"})
    String courseName,

    @JsonProperty("language")
    @JsonAlias("language")
    String language,

    @JsonProperty("topics")
    @JsonAlias("topics")
    List<TopicInput> topics,

    @JsonProperty("flashcards_per_topic")
    @JsonAlias({"flashcards_per_topic", "flashcardsPerTopic", "card_count", "count"})
    int flashcardsPerTopic,

    @JsonProperty("questions_per_topic")
    @JsonAlias({"questions_per_topic", "questionsPerTopic"})
    int questionsPerTopic,

    @JsonProperty("quiz_type")
    @JsonAlias({"quiz_type", "quizType"})
    String quizType,

    @JsonProperty("course_difficulty")
    @JsonAlias({"course_difficulty", "courseDifficulty"})
    String courseDifficulty,

    @JsonProperty("course_id")
    @JsonAlias({"course_id", "courseId"})
    Long courseId,

    @JsonProperty("total_questions")
    @JsonAlias({"total_questions", "totalQuestions", "question_count", "questionCount"})
    Integer totalQuestions,

    @JsonProperty("difficulty")
    @JsonAlias({"difficulty", "quiz_difficulty", "quizDifficulty"})
    String difficulty
) {
    public GenerateStudyKitRequest {
        if (quizType == null || quizType.isBlank()) {
            quizType = "MIXED";
        }
        if (difficulty == null || difficulty.isBlank()) {
            difficulty = "MEDIUM";
        } else {
            difficulty = difficulty.trim().toUpperCase(java.util.Locale.ROOT);
        }
        if (language == null || language.isBlank()) {
            language = "auto";
        }
        if (flashcardsPerTopic <= 0) {
            flashcardsPerTopic = 10;
        }
        if (questionsPerTopic <= 0) {
            questionsPerTopic = 5;
        } else if (questionsPerTopic > 30) {
            questionsPerTopic = 30;
        }
        if (totalQuestions != null) {
            totalQuestions = Math.max(1, Math.min(30, totalQuestions));
        }
        if (topics != null) {
            topics = topics.stream()
                    .map(t -> t == null ? null : new TopicInput(
                            t.ref(),
                            t.chapterTitle(),
                            t.subtopics(),
                            t.sourceExcerpt(),
                            Boolean.TRUE.equals(t.isHeavilyTested()),
                            Boolean.TRUE.equals(t.isHard())
                    ))
                    .toList();
        }
    }

    public GenerateStudyKitRequest(String courseName, String language, List<TopicInput> topics, int flashcardsPerTopic, int questionsPerTopic) {
        this(courseName, language, topics, flashcardsPerTopic, questionsPerTopic, "MIXED", null, null);
    }

    public GenerateStudyKitRequest(String courseName, String language, List<TopicInput> topics, int flashcardsPerTopic, int questionsPerTopic, String quizType) {
        this(courseName, language, topics, flashcardsPerTopic, questionsPerTopic, quizType, null, null);
    }

    public GenerateStudyKitRequest(String courseName, String language, List<TopicInput> topics, int flashcardsPerTopic, int questionsPerTopic, String quizType, String courseDifficulty) {
        this(courseName, language, topics, flashcardsPerTopic, questionsPerTopic, quizType, courseDifficulty, null, null);
    }

    public GenerateStudyKitRequest(String courseName, String language, List<TopicInput> topics, int flashcardsPerTopic, int questionsPerTopic, String quizType, String courseDifficulty, Long courseId) {
        this(courseName, language, topics, flashcardsPerTopic, questionsPerTopic, quizType, courseDifficulty, courseId, null, null);
    }

    public GenerateStudyKitRequest(String courseName, String language, List<TopicInput> topics, int flashcardsPerTopic, int questionsPerTopic, String quizType, String courseDifficulty, Long courseId, Integer totalQuestions) {
        this(courseName, language, topics, flashcardsPerTopic, questionsPerTopic, quizType, courseDifficulty, courseId, totalQuestions, null);
    }
}
