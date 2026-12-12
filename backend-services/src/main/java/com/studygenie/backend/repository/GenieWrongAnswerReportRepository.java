package com.studygenie.backend.repository;

import com.studygenie.backend.entity.GenieWrongAnswerReport;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface GenieWrongAnswerReportRepository extends JpaRepository<GenieWrongAnswerReport, Long> {
    boolean existsByMessageIdAndReporterId(Long messageId, Long reporterId);
}
