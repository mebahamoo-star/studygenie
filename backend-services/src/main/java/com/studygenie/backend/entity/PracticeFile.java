package com.studygenie.backend.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

@Entity
@Table(name = "practice_files")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PracticeFile {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "course_id", nullable = false)
    private Long courseId;

    @Column(name = "student_id", nullable = false)
    private Long studentId;

    @Column(name = "title", nullable = false, length = 200)
    private String title;

    @Column(name = "file_type", nullable = false, length = 32)
    private String fileType; // PROBLEM_SHEET | PAST_EXAM

    @Column(name = "file_name", nullable = false, length = 255)
    private String fileName;

    @Column(name = "content_type", length = 128)
    private String contentType;

    @Column(name = "content", nullable = false)
    private byte[] content;

    @Column(name = "linked_topic_ids_json", columnDefinition = "TEXT")
    private String linkedTopicIdsJson;

    @Column(name = "question_count")
    private Integer questionCount;

    @Column(name = "uploaded_at", nullable = false)
    private LocalDateTime uploadedAt;
}
