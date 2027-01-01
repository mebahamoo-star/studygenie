package com.studygenie.backend.repository;

import com.studygenie.backend.entity.ChatReport;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;

@Repository
public interface ChatReportRepository extends JpaRepository<ChatReport, Long>, JpaSpecificationExecutor<ChatReport> {
    boolean existsByMessageIdAndReporterId(Long messageId, Long reporterId);
    List<ChatReport> findByCourseIdOrderByCreatedAtDesc(Long courseId);
    List<ChatReport> findByMessageIdOrderByCreatedAtDescIdDesc(Long messageId);
    long countByMessageId(Long messageId);

    @Query("SELECT COUNT(DISTINCT r.messageId) FROM ChatReport r WHERE UPPER(r.status) IN :statuses")
    long countDistinctMessageIdByStatusIn(@Param("statuses") Collection<String> statuses);

    @Query("SELECT COUNT(DISTINCT r.messageId) FROM ChatReport r WHERE r.courseId = :courseId AND UPPER(r.status) IN :statuses")
    long countDistinctMessageIdByCourseIdAndStatusIn(@Param("courseId") Long courseId, @Param("statuses") Collection<String> statuses);
}
