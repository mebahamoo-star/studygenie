package com.studygenie.backend.config;

import com.studygenie.backend.entity.College;
import com.studygenie.backend.entity.Student;
import com.studygenie.backend.repository.CollegeRepository;
import com.studygenie.backend.repository.StudentRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Objects;

/**
 * Safely migrates legacy free-text {@code students.college} values to {@code students.college_id}
 * foreign keys pointing at {@code colleges}. Never deletes or overwrites student rows.
 * Unmatched values are preserved and logged/returned for manual fixing.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class StudentCollegeMigrator {

    public record UnmatchedStudentCollege(Long studentId, String email, Long universityId, String legacyCollegeText) {}
    public record MigrationReport(int checkedCount, int matchedCount, List<UnmatchedStudentCollege> unmatched) {}

    private final StudentRepository studentRepository;
    private final CollegeRepository collegeRepository;

    @EventListener(ApplicationReadyEvent.class)
    @Order(20)
    @Transactional
    public void runOnStartup() {
        MigrationReport report = migrateStudentColleges();
        if (report.matchedCount() > 0 || !report.unmatched().isEmpty()) {
            log.info("StudentCollegeMigrator: checked={}, matched={}, unmatched={}",
                    report.checkedCount(), report.matchedCount(), report.unmatched().size());
        }
        for (UnmatchedStudentCollege u : report.unmatched()) {
            log.warn("Unmatched Student.college for manual fix: studentId={}, email={}, universityId={}, college='{}'",
                    u.studentId(), u.email(), u.universityId(), u.legacyCollegeText());
        }
    }

    @Transactional
    public MigrationReport migrateStudentColleges() {
        List<Student> students = studentRepository.findAll();
        List<College> allColleges = collegeRepository.findAll();

        int checked = 0;
        int matched = 0;
        List<UnmatchedStudentCollege> unmatched = new ArrayList<>();

        for (Student student : students) {
            if (student.getCollegeRef() != null) {
                continue;
            }
            String raw = student.getCollege();
            if (raw == null || raw.isBlank()) {
                continue;
            }
            checked++;
            Long uniId = student.getUniversity() != null ? student.getUniversity().getId() : null;
            College found = findMatchingCollege(raw.trim(), uniId, allColleges);
            if (found != null) {
                student.setCollegeRef(found);
                studentRepository.save(student);
                matched++;
            } else {
                unmatched.add(new UnmatchedStudentCollege(
                        student.getId(), student.getEmail(), uniId, raw.trim()));
            }
        }
        return new MigrationReport(checked, matched, unmatched);
    }

    private College findMatchingCollege(String raw, Long uniId, List<College> allColleges) {
        String norm = normalize(raw);
        if (norm.isEmpty()) return null;

        // Prefer matching within the student's university first
        for (College c : allColleges) {
            if (uniId != null && (c.getUniversity() == null || !Objects.equals(c.getUniversity().getId(), uniId))) {
                continue;
            }
            if (matchesCollege(norm, c)) {
                return c;
            }
        }
        // If student had no university set, match globally if unique/first
        if (uniId == null) {
            for (College c : allColleges) {
                if (matchesCollege(norm, c)) {
                    return c;
                }
            }
        }
        return null;
    }

    private boolean matchesCollege(String normInput, College c) {
        if (c.getName() != null && normalize(c.getName()).equals(normInput)) {
            return true;
        }
        if (c.getNameAr() != null && normalize(c.getNameAr()).equals(normInput)) {
            return true;
        }
        return false;
    }

    private String normalize(String s) {
        return s.trim().toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
    }
}
