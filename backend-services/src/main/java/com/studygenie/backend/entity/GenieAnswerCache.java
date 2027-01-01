package com.studygenie.backend.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.LocalDateTime;

@Entity
@Table(
    name = "genie_answer_cache",
    uniqueConstraints = {
        @UniqueConstraint(
            name = "uk_genie_answer_cache_key",
            columnNames = {"course_id", "topic_scope", "normalized_question_hash", "content_hash"}
        )
    },
    indexes = {
        @Index(name = "idx_genie_cache_lookup", columnList = "course_id, topic_scope, normalized_question_hash, content_hash")
    }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class GenieAnswerCache {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "course_id", nullable = false)
    private Long courseId;

    @Column(name = "topic_scope", nullable = false, length = 32)
    private String topicScope;

    @Column(name = "normalized_question_hash", nullable = false, length = 64)
    private String normalizedQuestionHash;

    @Column(name = "content_hash", nullable = false, length = 64)
    private String contentHash;

    @Column(name = "answer_content", nullable = false, columnDefinition = "TEXT")
    private String answerContent;

    @Column(name = "citations_json", columnDefinition = "TEXT")
    private String citationsJson;

    @Column(name = "in_material", nullable = false)
    @Builder.Default
    private Boolean inMaterial = true;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;
}
