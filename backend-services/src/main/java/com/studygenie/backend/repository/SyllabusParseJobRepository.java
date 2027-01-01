package com.studygenie.backend.repository;

import com.studygenie.backend.entity.SyllabusParseJob;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface SyllabusParseJobRepository extends JpaRepository<SyllabusParseJob, Long> {
    List<SyllabusParseJob> findByCourseIdOrderByCreatedAtAsc(Long courseId);
    Optional<SyllabusParseJob> findFirstByCourseIdAndFileNameIgnoreCase(Long courseId, String fileName);
    void deleteByCourseId(Long courseId);
}
