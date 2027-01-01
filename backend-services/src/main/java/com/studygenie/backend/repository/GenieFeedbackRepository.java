package com.studygenie.backend.repository;

import com.studygenie.backend.entity.GenieFeedback;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface GenieFeedbackRepository extends JpaRepository<GenieFeedback, Long> {
    Optional<GenieFeedback> findByMessageIdAndStudentId(Long messageId, Long studentId);

    @Query("""
            SELECT f.messageId, f.helpful, COUNT(f)
            FROM GenieFeedback f
            WHERE f.messageId IN :messageIds
            GROUP BY f.messageId, f.helpful
            """)
    List<Object[]> countByMessageIds(@Param("messageIds") Collection<Long> messageIds);

    List<GenieFeedback> findByMessageIdInAndStudentId(Collection<Long> messageIds, Long studentId);
}
