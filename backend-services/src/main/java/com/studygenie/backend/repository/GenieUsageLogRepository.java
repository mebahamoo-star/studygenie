package com.studygenie.backend.repository;

import com.studygenie.backend.entity.GenieUsageLog;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

@Repository
public interface GenieUsageLogRepository extends JpaRepository<GenieUsageLog, Long> {

    @Query("""
            SELECT COUNT(g)
            FROM GenieUsageLog g
            WHERE g.userId = :userId
              AND g.usageDate = :usageDate
              AND g.cacheHit = false
              AND g.errorCode IS NULL
            """)
    long countDailyBillableByUser(@Param("userId") Long userId, @Param("usageDate") LocalDate usageDate);

    @Query("""
            SELECT COUNT(g)
            FROM GenieUsageLog g
            WHERE g.courseId = :courseId
              AND g.usageDate = :usageDate
              AND g.cacheHit = false
              AND g.errorCode IS NULL
            """)
    long countDailyBillableByCourse(@Param("courseId") Long courseId, @Param("usageDate") LocalDate usageDate);

    @Query("""
            SELECT COALESCE(SUM(g.estimatedCostUsd), 0)
            FROM GenieUsageLog g
            WHERE g.createdAt >= :monthStart
            """)
    BigDecimal sumSpendSince(@Param("monthStart") LocalDateTime monthStart);
}
