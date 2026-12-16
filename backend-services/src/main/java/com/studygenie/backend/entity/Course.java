package com.studygenie.backend.entity;

import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.entity.enums.CourseType;
import jakarta.persistence.*;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.LocalDateTime;

@Entity
@Table(name = "courses", uniqueConstraints = {
    @UniqueConstraint(columnNames = {"college_id", "name"})
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Course {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @NotBlank
    @Size(max = 150)
    @Column(name = "name", nullable = false, length = 150)
    private String name;

    @Size(max = 64)
    @Column(name = "code", length = 64)
    private String code;

    @NotNull
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "college_id", nullable = false)
    private College college;

    @NotNull
    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    @Builder.Default
    private CourseStatus status = CourseStatus.NO_SYLLABUS;

    @Enumerated(EnumType.STRING)
    @Column(name = "course_type", length = 24)
    @Builder.Default
    private CourseType courseType = CourseType.THEORY;

    public CourseType getEffectiveCourseType() {
        return courseType != null ? courseType : CourseType.THEORY;
    }

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @Column(name = "verified")
    @Builder.Default
    private Boolean verified = false;

    @Column(name = "locked")
    @Builder.Default
    private Boolean locked = false;

    @Column(name = "deleted_at")
    private LocalDateTime deletedAt;

    @Column(name = "owner_id")
    private Long ownerId;

    @Column(name = "archived_at")
    private LocalDateTime archivedAt;

    @Column(name = "archived_by")
    private Long archivedBy;

    @Column(name = "purge_after")
    private LocalDateTime purgeAfter;

    @Column(name = "empty_since")
    private LocalDateTime emptySince;

    @OneToOne(mappedBy = "course", fetch = FetchType.LAZY)
    private Syllabus syllabus;

    public boolean isVerified() {
        return Boolean.TRUE.equals(verified);
    }

    public boolean isLocked() {
        return Boolean.TRUE.equals(locked);
    }

    public boolean isDeleted() {
        return deletedAt != null;
    }

    public boolean isArchived() {
        return archivedAt != null;
    }

    public boolean isReadOnly() {
        return isArchived() || isDeleted() || isLocked();
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof Course)) return false;
        Course that = (Course) o;
        return id != null && id.equals(that.getId());
    }

    @Override
    public int hashCode() {
        return getClass().hashCode();
    }
}
