package com.studygenie.backend.repository;

import com.studygenie.backend.entity.CourseMember;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface CourseMemberRepository extends JpaRepository<CourseMember, Long> {
    Optional<CourseMember> findByCourseIdAndStudentId(Long courseId, Long studentId);
    List<CourseMember> findByCourseIdAndLeftAtIsNull(Long courseId);
    List<CourseMember> findByCourseId(Long courseId);
    List<CourseMember> findByStudentIdAndLeftAtIsNull(Long studentId);
    long countByCourseIdAndLeftAtIsNull(Long courseId);
    long countByCourseIdAndLeftAtIsNullAndStudentIdNot(Long courseId, Long studentId);
    void deleteByCourseId(Long courseId);
}
