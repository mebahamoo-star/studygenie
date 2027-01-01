package com.studygenie.backend.entity;

import jakarta.persistence.*;
import jakarta.validation.constraints.NotNull;
import lombok.*;

import java.time.LocalDate;
import java.time.LocalDateTime;

@Entity
@Table(name = "plan_tasks", indexes = {
    @Index(name = "idx_plan_tasks_study_plan_id", columnList = "study_plan_id"),
    @Index(name = "idx_plan_tasks_study_plan_date", columnList = "study_plan_id, scheduled_date")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PlanTask {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @NotNull
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "study_plan_id", nullable = false)
    private StudyPlan studyPlan;

    @NotNull
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "topic_id", nullable = false)
    private Topic topic;

    @NotNull
    @Column(name = "scheduled_date", nullable = false)
    private LocalDate scheduledDate;

    @NotNull
    @Column(name = "is_completed", nullable = false)
    @Builder.Default
    private Boolean isCompleted = false;

    @Column(name = "completed_at")
    private LocalDateTime completedAt;

    @Column(name = "task_type", length = 32)
    private String taskType;

    @Column(name = "practice_score_pct")
    private Double practiceScorePct;

    @Column(name = "minutes")
    private Integer minutes;

    @Column(name = "description", columnDefinition = "TEXT")
    private String description;

    @Column(name = "subtopics_json", columnDefinition = "TEXT")
    private String subtopicsJson;

    @Column(name = "xp_awarded")
    @Builder.Default
    private Boolean xpAwarded = false;

    @Column(name = "practice_file_id")
    private Long practiceFileId;

    @Column(name = "practice_file_name", length = 255)
    private String practiceFileName;

    @Column(name = "question_start")
    private Integer questionStart;

    @Column(name = "question_end")
    private Integer questionEnd;

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof PlanTask)) return false;
        PlanTask that = (PlanTask) o;
        return id != null && id.equals(that.getId());
    }

    @Override
    public int hashCode() {
        return getClass().hashCode();
    }
}
