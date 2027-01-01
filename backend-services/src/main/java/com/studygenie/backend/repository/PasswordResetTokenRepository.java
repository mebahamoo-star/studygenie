package com.studygenie.backend.repository;

import com.studygenie.backend.entity.PasswordResetToken;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface PasswordResetTokenRepository extends JpaRepository<PasswordResetToken, Long> {

    Optional<PasswordResetToken> findTopByStudentIdAndUsedFalseOrderByCreatedAtDesc(Long studentId);

    @Modifying
    @Query("UPDATE PasswordResetToken t SET t.used = true WHERE t.student.id = :studentId AND t.used = false")
    int invalidateAllForUser(@Param("studentId") Long studentId);
}
