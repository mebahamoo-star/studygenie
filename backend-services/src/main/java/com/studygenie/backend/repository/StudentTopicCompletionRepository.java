package com.studygenie.backend.repository;

import com.studygenie.backend.entity.StudentTopicCompletion;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface StudentTopicCompletionRepository extends JpaRepository<StudentTopicCompletion, Long> {

    boolean existsByStudentIdAndTopicId(Long studentId, Long topicId);

    @Query("SELECT stc.topic.id FROM StudentTopicCompletion stc WHERE stc.student.id = :studentId AND stc.courseId = :courseId")
    List<Long> findCompletedTopicIdsByStudentIdAndCourseId(@Param("studentId") Long studentId, @Param("courseId") Long courseId);

    void deleteByStudentIdAndCourseId(Long studentId, Long courseId);
}
