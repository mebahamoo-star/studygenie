package com.studygenie.backend.repository;

import com.studygenie.backend.entity.StudyDay;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;

@Repository
public interface StudyDayRepository extends JpaRepository<StudyDay, Long> {
    boolean existsByStudentIdAndStudyDate(Long studentId, LocalDate studyDate);
    List<StudyDay> findByStudentIdOrderByStudyDateAsc(Long studentId);
}
