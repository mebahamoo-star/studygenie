package com.studygenie.backend.dto.study;

import java.util.List;

public record ClientStudyKitResponse(
        String kitId,
        Long courseId,
        String courseName,
        String language,
        List<ClientTopicKit> topics,
        String quizTitle,
        String createdAt
) {
    public ClientStudyKitResponse(String kitId, List<ClientTopicKit> topics) {
        this(kitId, null, null, "en", topics, null, null);
    }

    public ClientStudyKitResponse(String kitId, Long courseId, String courseName, String language, List<ClientTopicKit> topics) {
        this(kitId, courseId, courseName, language, topics, null, null);
    }

    public ClientStudyKitResponse(String kitId, Long courseId, String courseName, String language, List<ClientTopicKit> topics, String quizTitle) {
        this(kitId, courseId, courseName, language, topics, quizTitle, null);
    }

    public static ClientStudyKitResponse fromStored(StoredStudyKit stored) {
        return fromStored(stored, null);
    }

    public static ClientStudyKitResponse fromStored(StoredStudyKit stored, String quizTitle) {
        java.util.concurrent.atomic.AtomicInteger remainingQuiz = new java.util.concurrent.atomic.AtomicInteger(30);
        List<ClientTopicKit> cappedTopics = stored.topics().stream().map(t -> {
            ClientTopicKit mapped = ClientTopicKit.fromStored(t);
            int allowed = Math.max(0, remainingQuiz.get());
            if (mapped.quiz().size() > allowed) {
                List<ClientQuizQuestion> trimmed = mapped.quiz().subList(0, allowed);
                remainingQuiz.addAndGet(-trimmed.size());
                return new ClientTopicKit(mapped.ref(), mapped.chapterTitle(), mapped.flashcards(), trimmed);
            }
            remainingQuiz.addAndGet(-mapped.quiz().size());
            return mapped;
        }).toList();
        return new ClientStudyKitResponse(
                stored.kitId(),
                stored.courseId(),
                stored.courseName(),
                stored.language(),
                cappedTopics,
                quizTitle,
                stored.createdAt()
        );
    }
}
