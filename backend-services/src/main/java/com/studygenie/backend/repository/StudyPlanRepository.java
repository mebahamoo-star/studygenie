package com.studygenie.backend.repository;

import com.studygenie.backend.entity.StudyPlan;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface StudyPlanRepository extends JpaRepository<StudyPlan, Long> {
    List<StudyPlan> findByStudentId(Long studentId);

    @org.springframework.data.jpa.repository.Query("SELECT sp FROM StudyPlan sp JOIN FETCH sp.course c LEFT JOIN FETCH c.college WHERE sp.student.id = :studentId AND COALESCE(sp.archived, false) = false")
    List<StudyPlan> findActiveByStudentIdWithCourse(@org.springframework.data.repository.query.Param("studentId") Long studentId);
    List<StudyPlan> findByCourseId(Long courseId);
    List<StudyPlan> findAllByStudentIdAndCourseIdOrderByExamDateAsc(Long studentId, Long courseId);
    Optional<StudyPlan> findByStudentIdAndCourseIdAndExamTypeIgnoreCase(Long studentId, Long courseId, String examType);
    Optional<StudyPlan> findFirstByStudentIdAndCourseIdOrderByExamDateAsc(Long studentId, Long courseId);
    Optional<StudyPlan> findByStudentIdAndCourseId(Long studentId, Long courseId);

    interface CoursePlanProgressProjection {
        Long getCourseId();
        Long getStudentId();
        Long getTotalTasks();
        Long getCompletedTasks();
    }

    @org.springframework.data.jpa.repository.Query("""
            SELECT sp.course.id AS courseId,
                   sp.student.id AS studentId,
                   COUNT(pt.id) AS totalTasks,
                   SUM(CASE WHEN COALESCE(pt.isCompleted, false) = true THEN 1 ELSE 0 END) AS completedTasks
            FROM StudyPlan sp
            LEFT JOIN PlanTask pt ON pt.studyPlan = sp
            WHERE sp.course.id IN :courseIds
            GROUP BY sp.id, sp.course.id, sp.student.id
            """)
    List<CoursePlanProgressProjection> findPlanProgressByCourseIds(@org.springframework.data.repository.query.Param("courseIds") java.util.Collection<Long> courseIds);
}
