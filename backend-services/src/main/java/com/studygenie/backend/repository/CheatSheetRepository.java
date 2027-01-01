package com.studygenie.backend.repository;

import com.studygenie.backend.entity.CheatSheet;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface CheatSheetRepository extends JpaRepository<CheatSheet, Long> {
    List<CheatSheet> findByCourseIdAndStudentIdOrderByPinnedDescUpdatedAtDesc(Long courseId, Long studentId);
    List<CheatSheet> findByCourseIdAndStudentIdAndContentHash(Long courseId, Long studentId, String contentHash);
    Optional<CheatSheet> findByIdAndCourseIdAndStudentId(Long id, Long courseId, Long studentId);
}
