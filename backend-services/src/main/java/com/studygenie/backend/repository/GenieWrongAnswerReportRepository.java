package com.studygenie.backend.repository;

import com.studygenie.backend.entity.GenieWrongAnswerReport;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;

@Repository
public interface GenieWrongAnswerReportRepository extends JpaRepository<GenieWrongAnswerReport, Long>, JpaSpecificationExecutor<GenieWrongAnswerReport> {
    boolean existsByMessageIdAndReporterId(Long messageId, Long reporterId);
    List<GenieWrongAnswerReport> findByMessageIdOrderByCreatedAtDescIdDesc(Long messageId);
    long countByMessageId(Long messageId);

    @Query("SELECT COUNT(DISTINCT r.messageId) FROM GenieWrongAnswerReport r WHERE UPPER(r.status) IN :statuses")
    long countDistinctMessageIdByStatusIn(@Param("statuses") Collection<String> statuses);

    @Query("SELECT COUNT(DISTINCT r.messageId) FROM GenieWrongAnswerReport r WHERE r.courseId = :courseId AND UPPER(r.status) IN :statuses")
    long countDistinctMessageIdByCourseIdAndStatusIn(@Param("courseId") Long courseId, @Param("statuses") Collection<String> statuses);
}
