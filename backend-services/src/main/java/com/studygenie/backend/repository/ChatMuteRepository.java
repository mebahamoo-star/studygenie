package com.studygenie.backend.repository;

import com.studygenie.backend.entity.ChatMute;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface ChatMuteRepository extends JpaRepository<ChatMute, Long> {

    Optional<ChatMute> findByCourseIdAndStudentId(Long courseId, Long studentId);

    @Query("""
            SELECT m FROM ChatMute m
            JOIN FETCH m.student s
            JOIN FETCH m.mutedBy mb
            WHERE m.course.id = :courseId
            ORDER BY m.createdAt DESC
            """)
    List<ChatMute> findAllByCourseIdWithUsers(@Param("courseId") Long courseId);

    void deleteByCourseIdAndStudentId(Long courseId, Long studentId);
}
