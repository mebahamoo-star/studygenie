package com.studygenie.backend.repository;

import com.studygenie.backend.entity.Syllabus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.Optional;

@Repository
public interface SyllabusRepository extends JpaRepository<Syllabus, Long> {
    Optional<Syllabus> findByCourseId(Long courseId);

    @Query("""
            SELECT s FROM Syllabus s
            LEFT JOIN FETCH s.uploadedBy u
            LEFT JOIN FETCH u.university
            WHERE s.course.id = :courseId
            """)
    Optional<Syllabus> findByCourseIdWithUploader(@Param("courseId") Long courseId);

    long countByCreatedAtGreaterThanEqual(LocalDateTime since);
}
