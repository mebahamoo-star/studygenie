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

    @org.springframework.data.jpa.repository.Query("SELECT cm.courseId, COUNT(cm) FROM CourseMember cm WHERE cm.courseId IN :courseIds AND cm.leftAt IS NULL GROUP BY cm.courseId")
    List<Object[]> countActiveByCourseIds(@org.springframework.data.repository.query.Param("courseIds") java.util.Collection<Long> courseIds);
    void deleteByCourseId(Long courseId);
}
