package com.studygenie.backend.repository;

import com.studygenie.backend.entity.ChatReadState;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface ChatReadStateRepository extends JpaRepository<ChatReadState, Long> {
    Optional<ChatReadState> findByCourseIdAndStudentId(Long courseId, Long studentId);
}
