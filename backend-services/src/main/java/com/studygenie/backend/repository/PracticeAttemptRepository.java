package com.studygenie.backend.repository;

import com.studygenie.backend.entity.PracticeAttempt;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface PracticeAttemptRepository extends JpaRepository<PracticeAttempt, Long> {
    List<PracticeAttempt> findByStudentIdAndCourseIdOrderByLoggedAtDesc(Long studentId, Long courseId);
    List<PracticeAttempt> findByStudentIdAndCourseIdAndTopicIdOrderByLoggedAtDesc(Long studentId, Long courseId, Long topicId);
}
