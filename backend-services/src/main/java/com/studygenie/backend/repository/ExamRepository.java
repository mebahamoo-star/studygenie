package com.studygenie.backend.repository;

import com.studygenie.backend.entity.Exam;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

@Repository
public interface ExamRepository extends JpaRepository<Exam, Long> {
    List<Exam> findByStudentIdOrderByDateAsc(Long studentId);
    Optional<Exam> findFirstByStudentIdAndDateLessThanOrderByDateDescIdDesc(Long studentId, LocalDate maxDateExclusive);
    Optional<Exam> findFirstByStudentIdAndCourseIgnoreCase(Long studentId, String course);
    Optional<Exam> findFirstByStudentIdAndCourseIgnoreCaseAndTypeIgnoreCase(Long studentId, String course, String type);
    Optional<Exam> findFirstByStudentIdAndCourseIdAndTypeIgnoreCase(Long studentId, Long courseId, String type);
    List<Exam> findByCourseId(Long courseId);
    List<Exam> findByCourseIgnoreCase(String courseName);

    @Query("""
            SELECT e FROM Exam e
            JOIN FETCH e.student s
            LEFT JOIN FETCH s.university u
            WHERE u.id = :universityId
              AND s.id <> :studentId
              AND e.date >= :today
            ORDER BY e.date ASC, e.id ASC
            """)
    List<Exam> findUpcomingChallengesByUniversity(
            @Param("universityId") Long universityId,
            @Param("studentId") Long studentId,
            @Param("today") LocalDate today,
            Pageable pageable
    );

    @Query("""
            SELECT e FROM Exam e
            JOIN FETCH e.student s
            LEFT JOIN FETCH s.university u
            WHERE (u.id = :universityId AND s.id <> :studentId AND e.date >= :today)
               OR s.id = :studentId
            ORDER BY e.date ASC, e.id ASC
            """)
    List<Exam> findChallengesAndOwnExams(
            @Param("universityId") Long universityId,
            @Param("studentId") Long studentId,
            @Param("today") LocalDate today
    );
}
