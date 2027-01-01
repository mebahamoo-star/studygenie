package com.studygenie.backend.repository;

import com.studygenie.backend.entity.CourseChat;
import com.studygenie.backend.entity.enums.CourseChatStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface CourseChatRepository extends JpaRepository<CourseChat, Long> {
    Optional<CourseChat> findFirstByCourseIdAndStatusOrderByCreatedAtDesc(Long courseId, CourseChatStatus status);
    Optional<CourseChat> findFirstByCourseIdOrderByCreatedAtDesc(Long courseId);
    List<CourseChat> findByCourseIdOrderByCreatedAtDesc(Long courseId);
    void deleteByCourseId(Long courseId);
}
