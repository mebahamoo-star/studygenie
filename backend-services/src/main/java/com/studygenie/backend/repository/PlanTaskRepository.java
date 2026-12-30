package com.studygenie.backend.repository;

import com.studygenie.backend.entity.PlanTask;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

@Repository
public interface PlanTaskRepository extends JpaRepository<PlanTask, Long> {
    List<PlanTask> findByStudyPlanIdAndScheduledDate(Long studyPlanId, LocalDate scheduledDate);
    List<PlanTask> findByStudyPlanId(Long studyPlanId);
    List<PlanTask> findByTopicId(Long topicId);

    interface PlanTaskSummary {
        Long getId();
        LocalDate getScheduledDate();
        String getTaskType();
        Integer getMinutes();
        String getDescription();
        String getSubtopicsJson();
        Boolean getIsCompleted();
        LocalDateTime getCompletedAt();
        Boolean getXpAwarded();
        Double getPracticeScorePct();
        Long getPracticeFileId();
        String getPracticeFileName();
        Integer getQuestionStart();
        Integer getQuestionEnd();
        Long getTopicId();
        String getTopicChapterTitle();
        Double getTopicEstimatedHours();
    }

    @Query("""
        SELECT pt.id AS id,
               pt.scheduledDate AS scheduledDate,
               pt.taskType AS taskType,
               pt.minutes AS minutes,
               pt.description AS description,
               pt.subtopicsJson AS subtopicsJson,
               pt.isCompleted AS isCompleted,
               pt.completedAt AS completedAt,
               pt.xpAwarded AS xpAwarded,
               pt.practiceScorePct AS practiceScorePct,
               pt.practiceFileId AS practiceFileId,
               pt.practiceFileName AS practiceFileName,
               pt.questionStart AS questionStart,
               pt.questionEnd AS questionEnd,
               t.id AS topicId,
               t.chapterTitle AS topicChapterTitle,
               t.estimatedHours AS topicEstimatedHours
        FROM PlanTask pt
        LEFT JOIN pt.topic t
        WHERE pt.studyPlan.id = :studyPlanId
        ORDER BY pt.scheduledDate ASC,
                 CASE WHEN UPPER(COALESCE(pt.taskType, 'STUDY')) = 'STUDY' THEN 0 ELSE 1 END ASC,
                 pt.id ASC
        """)
    List<PlanTaskSummary> findPlanTaskSummariesByStudyPlanId(@Param("studyPlanId") Long studyPlanId);

    interface ScheduledLoadRow {
        LocalDate getScheduledDate();
        Integer getMinutes();
    }

    @Query("""
        SELECT pt.scheduledDate AS scheduledDate, pt.minutes AS minutes
        FROM PlanTask pt
        JOIN pt.studyPlan sp
        WHERE sp.student.id = :studentId
          AND COALESCE(sp.archived, false) = false
          AND (:excludePlanId IS NULL OR sp.id <> :excludePlanId)
          AND (:currentExamDate IS NULL OR sp.examDate IS NULL OR sp.examDate <= :currentExamDate)
          AND COALESCE(pt.isCompleted, false) = false
          AND pt.scheduledDate BETWEEN :fromDate AND :toDate
        """)
    List<ScheduledLoadRow> findIncompleteTaskLoadByStudent(
            @Param("studentId") Long studentId,
            @Param("excludePlanId") Long excludePlanId,
            @Param("currentExamDate") LocalDate currentExamDate,
            @Param("fromDate") LocalDate fromDate,
            @Param("toDate") LocalDate toDate);

    interface DashboardPlanTaskSummary extends PlanTaskSummary {
        Long getStudyPlanId();
        Long getCourseId();
    }

    @Query("""
        SELECT pt.id AS id,
               sp.id AS studyPlanId,
               sp.course.id AS courseId,
               pt.scheduledDate AS scheduledDate,
               pt.taskType AS taskType,
               pt.minutes AS minutes,
               pt.description AS description,
               pt.subtopicsJson AS subtopicsJson,
               pt.isCompleted AS isCompleted,
               pt.completedAt AS completedAt,
               pt.xpAwarded AS xpAwarded,
               pt.practiceScorePct AS practiceScorePct,
               pt.practiceFileId AS practiceFileId,
               pt.practiceFileName AS practiceFileName,
               pt.questionStart AS questionStart,
               pt.questionEnd AS questionEnd,
               t.id AS topicId,
               t.chapterTitle AS topicChapterTitle,
               t.estimatedHours AS topicEstimatedHours
        FROM PlanTask pt
        JOIN pt.studyPlan sp
        LEFT JOIN pt.topic t
        WHERE sp.student.id = :studentId
          AND COALESCE(sp.archived, false) = false
          AND pt.scheduledDate BETWEEN :fromDate AND :toDate
        ORDER BY pt.scheduledDate ASC,
                 CASE WHEN UPPER(COALESCE(pt.taskType, 'STUDY')) = 'STUDY' THEN 0 ELSE 1 END ASC,
                 pt.id ASC
        """)
    List<DashboardPlanTaskSummary> findDashboardPlanTasksByStudentId(
            @Param("studentId") Long studentId,
            @Param("fromDate") LocalDate fromDate,
            @Param("toDate") LocalDate toDate);

    interface StudyPlanTaskCountsProjection {
        Long getStudyPlanId();
        Long getTotalTasks();
        Long getCompletedTasks();
        Long getOverdueTasks();
    }

    @Query("""
        SELECT pt.studyPlan.id AS studyPlanId,
               COUNT(pt.id) AS totalTasks,
               COALESCE(SUM(CASE WHEN COALESCE(pt.isCompleted, false) = true THEN 1L ELSE 0L END), 0L) AS completedTasks,
               COALESCE(SUM(CASE WHEN COALESCE(pt.isCompleted, false) = false AND pt.scheduledDate < :today THEN 1L ELSE 0L END), 0L) AS overdueTasks
        FROM PlanTask pt
        WHERE pt.studyPlan.id IN :studyPlanIds
        GROUP BY pt.studyPlan.id
        """)
    List<StudyPlanTaskCountsProjection> aggregateTaskCountsByStudyPlanIds(
            @Param("studyPlanIds") Collection<Long> studyPlanIds,
            @Param("today") LocalDate today);
}
