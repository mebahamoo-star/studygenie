package com.studygenie.backend.repository;

import com.studygenie.backend.entity.CourseLifecycleLog;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface CourseLifecycleLogRepository extends JpaRepository<CourseLifecycleLog, Long> {
    List<CourseLifecycleLog> findByCourseIdOrderByCreatedAtDesc(Long courseId);
}
