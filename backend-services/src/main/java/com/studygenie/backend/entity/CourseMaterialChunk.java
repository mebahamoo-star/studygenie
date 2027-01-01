package com.studygenie.backend.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.LocalDateTime;

@Entity
@Table(
    name = "course_material_chunks",
    indexes = {
        @Index(name = "idx_course_material_chunks_lookup", columnList = "course_id, source_type, source_id, file_hash")
    }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CourseMaterialChunk {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "course_id", nullable = false)
    private Long courseId;

    @Column(name = "source_type", nullable = false, length = 24)
    private String sourceType; // SYLLABUS | PRACTICE

    @Column(name = "source_id", nullable = false)
    private Long sourceId;

    @Column(name = "source_title", nullable = false, length = 255)
    private String sourceTitle;

    @Column(name = "file_hash", nullable = false, length = 64)
    private String fileHash;

    @Column(name = "linked_topic_ids_json", columnDefinition = "TEXT")
    private String linkedTopicIdsJson;

    @Column(name = "chunk_index", nullable = false)
    private Integer chunkIndex;

    @Column(name = "page_number")
    private Integer pageNumber;

    @Column(name = "chunk_text", nullable = false, columnDefinition = "TEXT")
    private String chunkText;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;
}
