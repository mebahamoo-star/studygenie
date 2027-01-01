package com.studygenie.backend.repository;

import com.studygenie.backend.entity.CheatSheetGenerationLog;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDate;

public interface CheatSheetGenerationLogRepository extends JpaRepository<CheatSheetGenerationLog, Long> {
    long countByStudentIdAndGeneratedDate(Long studentId, LocalDate generatedDate);
}
