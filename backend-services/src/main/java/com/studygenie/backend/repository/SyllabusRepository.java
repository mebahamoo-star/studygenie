package com.studygenie.backend.repository;

import com.studygenie.backend.entity.Syllabus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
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

    interface ChallengeSyllabusTopicRow {
        Long getCourseId();
        Long getUploaderId();
        String getUploaderFullName();
        Boolean getUploaderShowInCommunityLists();
        Long getUploaderUniversityId();
        String getChapterTitle();
        Double getEstimatedHours();
    }

    @Query("""
            SELECT s.course.id AS courseId,
                   u.id AS uploaderId,
                   u.fullName AS uploaderFullName,
                   u.showInCommunityLists AS uploaderShowInCommunityLists,
                   uu.id AS uploaderUniversityId,
                   t.chapterTitle AS chapterTitle,
                   t.estimatedHours AS estimatedHours
            FROM Syllabus s
            LEFT JOIN s.uploadedBy u
            LEFT JOIN u.university uu
            LEFT JOIN Topic t ON t.syllabus = s
            WHERE s.course.id IN :courseIds
            """)
    List<ChallengeSyllabusTopicRow> findChallengeSyllabusAndTopicMetrics(@Param("courseIds") java.util.Collection<Long> courseIds);
}
