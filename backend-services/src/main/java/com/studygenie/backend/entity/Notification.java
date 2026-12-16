package com.studygenie.backend.entity;

import com.studygenie.backend.entity.enums.NotificationType;
import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

@Entity
@Table(name = "notifications", indexes = {
        @Index(name = "idx_notifications_recipient_updated", columnList = "recipient_id, updated_at"),
        @Index(name = "idx_notifications_recipient_read", columnList = "recipient_id, is_read")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Notification {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "recipient_id", nullable = false)
    private Long recipientId;

    @Enumerated(EnumType.STRING)
    @Column(name = "type", nullable = false, length = 32)
    private NotificationType type;

    @Column(name = "course_id")
    private Long courseId;

    @Column(name = "course_name", length = 200)
    private String courseName;

    @Column(name = "channel", length = 32)
    private String channel;

    @Column(name = "source_id")
    private Long sourceId;

    @Column(name = "parent_source_id")
    private Long parentSourceId;

    @Column(name = "sender_id")
    private Long senderId;

    @Column(name = "sender_name", length = 150)
    private String senderName;

    @Column(name = "preview", length = 500)
    private String preview;

    @Column(name = "unread_count", nullable = false)
    @Builder.Default
    private int unreadCount = 1;

    @Column(name = "is_read", nullable = false)
    @Builder.Default
    private boolean read = false;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    @PrePersist
    void onCreate() {
        LocalDateTime now = LocalDateTime.now();
        if (createdAt == null) {
            createdAt = now;
        }
        if (updatedAt == null) {
            updatedAt = now;
        }
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = LocalDateTime.now();
    }
}
