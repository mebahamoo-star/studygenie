package com.studygenie.backend.config;

import com.studygenie.backend.entity.Course;
import com.studygenie.backend.entity.Student;
import com.studygenie.backend.repository.CourseRepository;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.service.browse.CourseLifecycleService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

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

    @EventListener(ApplicationReadyEvent.class)
    @Transactional
    public void backfillCourseOwnersAndChats() {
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

                if (!course.isDeleted() && !course.isArchived()) {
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
}
