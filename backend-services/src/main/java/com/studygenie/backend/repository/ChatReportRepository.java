package com.studygenie.backend.repository;

import com.studygenie.backend.entity.ChatReport;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface ChatReportRepository extends JpaRepository<ChatReport, Long> {
    boolean existsByMessageIdAndReporterId(Long messageId, Long reporterId);
    List<ChatReport> findByCourseIdOrderByCreatedAtDesc(Long courseId);
}
