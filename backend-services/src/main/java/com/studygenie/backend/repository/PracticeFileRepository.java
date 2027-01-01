package com.studygenie.backend.repository;

import com.studygenie.backend.entity.PracticeFile;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface PracticeFileRepository extends JpaRepository<PracticeFile, Long> {
    List<PracticeFile> findByCourseIdOrderByUploadedAtDesc(Long courseId);
    Optional<PracticeFile> findByIdAndCourseId(Long id, Long courseId);
}
