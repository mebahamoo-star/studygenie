package com.studygenie.backend.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

@Entity
@Table(name = "cheat_sheets", indexes = {
    @Index(name = "idx_cheat_sheets_course_student", columnList = "course_id, student_id"),
    @Index(name = "idx_cheat_sheets_hash", columnList = "course_id, student_id, content_hash")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CheatSheet {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "course_id", nullable = false)
    private Long courseId;

    @Column(name = "student_id", nullable = false)
    private Long studentId;

    @Column(name = "chapter_id", length = 128)
    private String chapterId;

    @Column(name = "chapter_number")
    private Integer chapterNumber;

    @Column(name = "chapter_title", nullable = false, length = 255)
    private String chapterTitle;

    @Column(name = "content_hash", nullable = false, length = 64)
    private String contentHash;

    @Column(name = "table_type", nullable = false, length = 32)
    private String tableType; // FORMULAS | COMPARISON | TERMS | STEPS

    @Column(name = "title", nullable = false, length = 255)
    private String title;

    @Column(name = "columns_json", columnDefinition = "TEXT")
    private String columnsJson;

    @Column(name = "rows_json", columnDefinition = "TEXT")
    private String rowsJson;

    @Column(name = "source_topic_ids_json", columnDefinition = "TEXT")
    private String sourceTopicIdsJson;

    @Column(name = "pinned", nullable = false)
    @Builder.Default
    private Boolean pinned = false;

    @Column(name = "self_test_results_json", columnDefinition = "TEXT")
    private String selfTestResultsJson;

    @Column(name = "model_used", length = 64)
    private String modelUsed;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;
}
