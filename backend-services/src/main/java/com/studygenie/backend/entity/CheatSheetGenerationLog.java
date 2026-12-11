package com.studygenie.backend.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDate;
import java.time.LocalDateTime;

@Entity
@Table(name = "cheat_sheet_generation_logs", indexes = {
    @Index(name = "idx_cheat_sheet_logs_student_date", columnList = "student_id, generated_date")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CheatSheetGenerationLog {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "student_id", nullable = false)
    private Long studentId;

    @Column(name = "course_id", nullable = false)
    private Long courseId;

    @Column(name = "content_hash", nullable = false, length = 64)
    private String contentHash;

    @Column(name = "generated_date", nullable = false)
    private LocalDate generatedDate;

    @Column(name = "tables_count", nullable = false)
    private Integer tablesCount;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;
}
