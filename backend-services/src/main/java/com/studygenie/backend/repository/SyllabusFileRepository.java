package com.studygenie.backend.repository;

import com.studygenie.backend.entity.SyllabusFile;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface SyllabusFileRepository extends JpaRepository<SyllabusFile, Long> {
    List<SyllabusFile> findByCourseId(Long courseId);
    Optional<SyllabusFile> findByCourseIdAndFileNameIgnoreCase(Long courseId, String fileName);
    Optional<SyllabusFile> findFirstByCourseIdOrderByUploadedAtDesc(Long courseId);
}
