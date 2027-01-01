package com.studygenie.backend.repository;

import com.studygenie.backend.entity.CourseMaterialChunk;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface CourseMaterialChunkRepository extends JpaRepository<CourseMaterialChunk, Long> {
    List<CourseMaterialChunk> findByCourseIdOrderByIdAsc(Long courseId);
    List<CourseMaterialChunk> findByCourseIdAndSourceTypeAndSourceIdAndFileHashOrderByChunkIndexAsc(
            Long courseId,
            String sourceType,
            Long sourceId,
            String fileHash
    );
    void deleteByCourseIdAndSourceTypeAndSourceTitle(Long courseId, String sourceType, String sourceTitle);
}
