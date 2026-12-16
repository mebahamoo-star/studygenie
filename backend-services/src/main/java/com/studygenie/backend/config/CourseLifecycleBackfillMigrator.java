package com.studygenie.backend.config;

import com.studygenie.backend.entity.Course;
import com.studygenie.backend.entity.Student;
import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.repository.CourseRepository;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.service.browse.CourseLifecycleService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import javax.sql.DataSource;
import java.sql.Connection;

import java.util.List;
import java.util.Optional;

/**
 * Backfills legacy null-owner courses to Mohammed and ensures course_members / course_chats exist.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class CourseLifecycleBackfillMigrator {

    private final CourseRepository courseRepository;
    private final StudentRepository studentRepository;
    private final CourseLifecycleService courseLifecycleService;
    private final JdbcTemplate jdbcTemplate;
    private final DataSource dataSource;

    @EventListener(ApplicationReadyEvent.class)
    @Transactional
    public void backfillCourseOwnersAndChats() {
        ensureCoursesStatusCheckAllowsDraft();
        try {
            Optional<Student> mohammedOpt = studentRepository.findFirstByFullNameIgnoreCase("mohammed")
                    .or(() -> studentRepository.findFirstByFullNameContainingIgnoreCaseOrderByIdAsc("mohammed"));

            Long mohammedId = mohammedOpt.map(Student::getId).orElse(null);
            List<Course> courses = courseRepository.findAll();
            int assignedCount = 0;

            for (Course course : courses) {
                if (course.getOwnerId() == null && mohammedId != null) {
                    course.setOwnerId(mohammedId);
                    courseRepository.save(course);
                    assignedCount++;
                }

                if (course.getOwnerId() != null) {
                    courseLifecycleService.ensureActiveMember(course, course.getOwnerId());
                }

                for (Long enrolledStudentId : studentRepository.findStudentIdsEnrolledInCourse(course.getId())) {
                    courseLifecycleService.ensureActiveMember(course, enrolledStudentId);
                }

                if (!course.isDeleted() && !course.isArchived() && course.getStatus() != CourseStatus.DRAFT) {
                    courseLifecycleService.ensureActiveChat(course.getId());
                }
            }

            if (assignedCount > 0) {
                log.info("Assigned {} legacy null-owner course(s) to Mohammed (studentId={})", assignedCount, mohammedId);
            }
        } catch (Exception e) {
            log.warn("Non-fatal course lifecycle backfill warning: {}", e.getMessage());
        }
    }

    private void ensureCoursesStatusCheckAllowsDraft() {
        try (Connection conn = dataSource.getConnection()) {
            String product = conn.getMetaData().getDatabaseProductName();
            if (product != null && product.toLowerCase().contains("postgresql")) {
                jdbcTemplate.execute("ALTER TABLE courses DROP CONSTRAINT IF EXISTS courses_status_check");
                jdbcTemplate.execute(
                        "ALTER TABLE courses ADD CONSTRAINT courses_status_check "
                                + "CHECK (status IN ('DRAFT', 'NO_SYLLABUS', 'PENDING_PARSE', 'PARSING', 'READY', 'FAILED'))"
                );
            }
        } catch (Exception e) {
            log.warn("Could not update courses_status_check constraint: {}", e.getMessage());
        }
    }
}
