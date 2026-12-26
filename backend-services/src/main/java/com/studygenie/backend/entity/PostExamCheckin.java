package com.studygenie.backend.entity;

import com.studygenie.backend.entity.enums.PostExamCheckinStatus;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.LocalDateTime;

@Entity
@Table(
    name = "post_exam_checkins",
    uniqueConstraints = {
        @UniqueConstraint(name = "uq_post_exam_checkins_user_exam", columnNames = {"user_id", "exam_id"})
    },
    indexes = {
        @Index(name = "idx_post_exam_checkins_user", columnList = "user_id"),
        @Index(name = "idx_post_exam_checkins_user_enrollment", columnList = "user_id, enrollment_key")
    }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PostExamCheckin {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "exam_id")
    private Long examId;

    @Column(name = "enrollment_key", length = 255)
    private String enrollmentKey;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private PostExamCheckinStatus status;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;
}
