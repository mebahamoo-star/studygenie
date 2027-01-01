package com.studygenie.backend.entity;

import com.studygenie.backend.entity.enums.ChatMessageType;
import jakarta.persistence.*;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.LocalDateTime;

@Entity
@Table(name = "chat_messages", indexes = {
    @Index(name = "idx_chat_messages_course_created", columnList = "course_id, created_at"),
    @Index(name = "idx_chat_messages_parent", columnList = "parent_id"),
    @Index(name = "idx_chat_messages_topic", columnList = "topic_id")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ChatMessage {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @NotNull
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "course_id", nullable = false)
    private Course course;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "sender_id")
    private Student sender;

    @NotBlank
    @Column(name = "content", nullable = false, columnDefinition = "TEXT")
    private String content;

    @Column(name = "parent_id")
    private Long parentId;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "topic_id")
    private Topic topic;

    @NotNull
    @Enumerated(EnumType.STRING)
    @Column(name = "type", nullable = false, length = 20)
    @Builder.Default
    private ChatMessageType type = ChatMessageType.GENERAL;

    @NotNull
    @Column(name = "is_answer", nullable = false)
    @Builder.Default
    private Boolean isAnswer = false;

    @NotNull
    @Column(name = "pinned", nullable = false)
    @Builder.Default
    private Boolean pinned = false;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @Column(name = "deleted_at")
    private LocalDateTime deletedAt;

    @Builder.Default
    @Column(name = "anonymized", nullable = false)
    private Boolean anonymized = false;

    @Column(name = "bot_status", length = 24)
    private String botStatus;

    @Column(name = "citations_json", columnDefinition = "TEXT")
    private String citationsJson;

    @Column(name = "cached_from_at")
    private LocalDateTime cachedFromAt;

    @Column(name = "trigger_message_id")
    private Long triggerMessageId;

    public boolean isDeleted() {
        return deletedAt != null;
    }

    public boolean isAnonymized() {
        return Boolean.TRUE.equals(anonymized);
    }

    public boolean isAnswerMarked() {
        return Boolean.TRUE.equals(isAnswer);
    }

    public boolean isPinnedMessage() {
        return Boolean.TRUE.equals(pinned);
    }
}
