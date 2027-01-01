package com.studygenie.backend.entity;

import com.studygenie.backend.entity.enums.AccountStatus;
import com.studygenie.backend.entity.enums.Role;
import jakarta.persistence.*;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.LocalDate;
import java.time.LocalDateTime;

@Entity
@Table(name = "students", uniqueConstraints = {
    @UniqueConstraint(columnNames = "email")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Student {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @NotBlank
    @Size(max = 100)
    @Column(name = "full_name", nullable = false, length = 100)
    private String fullName;

    @Column(name = "full_name_updated_at")
    private LocalDateTime fullNameUpdatedAt;

    @NotBlank
    @Email
    @Size(max = 150)
    @Column(name = "email", nullable = false, unique = true, length = 150)
    private String email;

    @NotBlank
    @Size(max = 255)
    @Column(name = "password", nullable = false, length = 255)
    private String password;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "university_id")
    private University university;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "college_id")
    private College collegeRef;

    @Size(max = 150)
    @Column(name = "college", length = 150)
    private String college;

    @Size(max = 150)
    @Column(name = "department", length = 150)
    private String department;

    @Builder.Default
    @Column(name = "show_in_community_lists")
    private Boolean showInCommunityLists = true;

    public Long getEffectiveCollegeId() {
        return collegeRef != null ? collegeRef.getId() : null;
    }

    public String getEffectiveCollegeName() {
        if (collegeRef != null && collegeRef.getName() != null && !collegeRef.getName().isBlank()) {
            return collegeRef.getName();
        }
        return college;
    }

    public boolean isShowInCommunityLists() {
        return !Boolean.FALSE.equals(showInCommunityLists);
    }

    @NotNull
    @Column(name = "genie_points", nullable = false)
    @Builder.Default
    private Integer geniePoints = 0;

    @NotNull
    @Column(name = "streak_count", nullable = false)
    @Builder.Default
    private Integer streakCount = 0;

    @NotNull
    @Column(name = "longest_streak_days", nullable = false)
    @Builder.Default
    private Integer longestStreakDays = 0;

    @Column(name = "last_study_date")
    private LocalDate lastStudyDate;

    @Column(name = "timezone", length = 64)
    private String timezone;

    @Column(name = "auth_provider", length = 30)
    @Builder.Default
    private String authProvider = "LOCAL";

    @Column(name = "provider_id", length = 255)
    private String providerId;

    @Column(name = "avatar_url", length = 512)
    private String avatarUrl;

    @Column(name = "avatar_path", length = 512)
    private String avatarPath;

    @Column(name = "avatar_updated_at")
    private LocalDateTime avatarUpdatedAt;

    @Enumerated(EnumType.STRING)
    @Column(name = "role", length = 30)
    @Builder.Default
    private Role role = Role.STUDENT;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", length = 30)
    @Builder.Default
    private AccountStatus status = AccountStatus.ACTIVE;

    @Column(name = "last_active_at")
    private LocalDateTime lastActiveAt;

    @Column(name = "email_verified")
    @Builder.Default
    private Boolean emailVerified = false;

    @Column(name = "verification_otp_hash", length = 255)
    private String verificationOtpHash;

    @Column(name = "verification_otp_expires_at")
    private LocalDateTime verificationOtpExpiresAt;

    @Column(name = "verification_otp_sent_at")
    private LocalDateTime verificationOtpSentAt;

    public boolean isEmailVerified() {
        return Boolean.TRUE.equals(emailVerified);
    }

    public Role getRole() {
        return role != null ? role : Role.STUDENT;
    }

    public AccountStatus getStatus() {
        return status != null ? status : AccountStatus.ACTIVE;
    }

    @PrePersist
    @PreUpdate
    private void ensureDefaults() {
        if (this.role == null) {
            this.role = Role.STUDENT;
        }
        if (this.status == null) {
            this.status = AccountStatus.ACTIVE;
        }
        if (this.emailVerified == null) {
            this.emailVerified = false;
        }
    }

    @ManyToMany(fetch = FetchType.LAZY)
    @JoinTable(
        name = "student_courses",
        joinColumns = @JoinColumn(name = "student_id"),
        inverseJoinColumns = @JoinColumn(name = "course_id"),
        indexes = {
            @Index(name = "idx_student_courses_course_id", columnList = "course_id"),
            @Index(name = "idx_student_courses_student_id", columnList = "student_id")
        }
    )
    @Builder.Default
    private java.util.Set<Course> enrolledCourses = new java.util.HashSet<>();

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof Student)) return false;
        Student that = (Student) o;
        return id != null && id.equals(that.getId());
    }

    @Override
    public int hashCode() {
        return getClass().hashCode();
    }
}
