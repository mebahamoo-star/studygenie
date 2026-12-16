package com.studygenie.backend.repository;

import com.studygenie.backend.entity.Course;
import com.studygenie.backend.entity.enums.CourseStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

@Repository
public interface CourseRepository extends JpaRepository<Course, Long>, JpaSpecificationExecutor<Course> {
    List<Course> findByCollegeId(Long collegeId);
    Optional<Course> findFirstByNameIgnoreCase(String name);
    List<Course> findByOwnerIdAndStatusOrderByCreatedAtDesc(Long ownerId, CourseStatus status);
    List<Course> findByStatusAndCreatedAtBefore(CourseStatus status, LocalDateTime cutoff);
    long countByDeletedAtIsNull();
    long countByStatusAndDeletedAtIsNull(CourseStatus status);

    @Query("""
            SELECT c FROM Course c
            JOIN FETCH c.college col
            WHERE col.university.id = :universityId
              AND c.deletedAt IS NULL
              AND c.status <> com.studygenie.backend.entity.enums.CourseStatus.DRAFT
            """)
    List<Course> findActiveByUniversityId(@Param("universityId") Long universityId);

    @Query("""
            SELECT c FROM Course c
            JOIN FETCH c.college col
            WHERE col.university.id = :universityId
              AND col.id = :collegeId
              AND c.deletedAt IS NULL
              AND c.archivedAt IS NULL
              AND c.status <> com.studygenie.backend.entity.enums.CourseStatus.DRAFT
            """)
    List<Course> findActiveByUniversityAndCollegeId(
            @Param("universityId") Long universityId,
            @Param("collegeId") Long collegeId
    );
}
