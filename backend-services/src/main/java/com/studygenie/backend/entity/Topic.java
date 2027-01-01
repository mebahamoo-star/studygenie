package com.studygenie.backend.entity;

import jakarta.persistence.*;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.*;

@Entity
@Table(name = "topics", uniqueConstraints = {
    @UniqueConstraint(columnNames = {"syllabus_id", "order_index"})
}, indexes = {
    @Index(name = "idx_topics_syllabus_id", columnList = "syllabus_id")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Topic {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @NotNull
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "syllabus_id", nullable = false)
    private Syllabus syllabus;

    @NotBlank
    @Size(max = 255)
    @Column(name = "chapter_title", nullable = false, length = 255)
    private String chapterTitle;

    @NotNull
    @Column(name = "order_index", nullable = false)
    private Integer orderIndex;

    @NotNull
    @Column(name = "estimated_hours", nullable = false)
    private Double estimatedHours;

    @Column(name = "importance")
    @Builder.Default
    private Integer importance = 3;

    @Column(name = "content_excerpt", columnDefinition = "TEXT")
    private String contentExcerpt;

    @Column(name = "complexity", length = 16)
    @Builder.Default
    private String complexity = "medium";

    @Column(name = "is_core")
    @Builder.Default
    private Boolean isCore = true;

    @Column(name = "custom_minutes")
    private Integer customMinutes;

    @Column(name = "slide_count")
    private Integer slideCount;

    @Column(name = "review_data_json", columnDefinition = "TEXT")
    private String reviewDataJson;

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof Topic)) return false;
        Topic that = (Topic) o;
        return id != null && id.equals(that.getId());
    }

    @Override
    public int hashCode() {
        return getClass().hashCode();
    }
}
