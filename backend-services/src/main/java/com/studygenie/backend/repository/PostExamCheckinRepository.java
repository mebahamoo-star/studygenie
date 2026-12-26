package com.studygenie.backend.repository;

import com.studygenie.backend.entity.PostExamCheckin;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface PostExamCheckinRepository extends JpaRepository<PostExamCheckin, Long> {
    Optional<PostExamCheckin> findByUserIdAndExamId(Long userId, Long examId);
    Optional<PostExamCheckin> findFirstByUserIdAndEnrollmentKeyAndExamIdIsNull(Long userId, String enrollmentKey);
    Optional<PostExamCheckin> findFirstByUserIdAndEnrollmentKey(Long userId, String enrollmentKey);
}
