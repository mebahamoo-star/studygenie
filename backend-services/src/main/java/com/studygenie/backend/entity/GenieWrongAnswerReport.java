package com.studygenie.backend.entity;

import jakarta.persistence.*;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.LocalDateTime;

@Entity
@Table(name = "genie_wrong_answer_reports")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class GenieWrongAnswerReport {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "message_id", nullable = false)
    private Long messageId;

    @Column(name = "course_id", nullable = false)
    private Long courseId;

    @Column(name = "reporter_id", nullable = false)
    private Long reporterId;

    @NotBlank
    @Size(max = 120)
    @Column(name = "reason", nullable = false, length = 120)
    private String reason;

    @Size(max = 1000)
    @Column(name = "details", length = 1000)
    private String details;

    @Column(name = "status", nullable = false, length = 30)
    @Builder.Default
    private String status = "PENDING";

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;
}
