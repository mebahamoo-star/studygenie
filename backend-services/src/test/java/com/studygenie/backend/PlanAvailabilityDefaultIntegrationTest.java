package com.studygenie.backend;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.dto.settings.AvailabilityBlockDto;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.entity.enums.Role;
import com.studygenie.backend.repository.*;
import com.studygenie.backend.service.browse.CourseService;
import com.studygenie.backend.service.settings.UserSettingsService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("test")
public class PlanAvailabilityDefaultIntegrationTest {

    @Autowired private CourseService courseService;
    @Autowired private UserSettingsService userSettingsService;
    @Autowired private StudentRepository studentRepository;
    @Autowired private UniversityRepository universityRepository;
    @Autowired private CollegeRepository collegeRepository;
    @Autowired private CourseRepository courseRepository;
    @Autowired private SyllabusRepository syllabusRepository;
    @Autowired private TopicRepository topicRepository;
    @Autowired private StudyPlanRepository studyPlanRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private ObjectMapper objectMapper;

    @Test
    void joinChallengeUsesSavedAvailabilityWhenRequestGivesNoHoursAndRespectsExplicitOverride() throws Exception {
        String suffix = String.valueOf(System.nanoTime());
        University uni = universityRepository.save(University.builder().name("Plan Uni " + suffix).build());
        College college = collegeRepository.save(College.builder().name("Eng " + suffix).university(uni).build());
        Student student = studentRepository.save(Student.builder()
                .fullName("Plan Student")
                .email("plan-avail-" + suffix + "@test.edu")
                .password(passwordEncoder.encode("Pass1234!"))
                .role(Role.STUDENT)
                .university(uni)
                .collegeRef(college)
                .college(college.getName())
                .build());

        Course course = courseRepository.save(Course.builder()
                .name("Algorithms " + suffix)
                .code("CS" + suffix.substring(suffix.length() - 4))
                .college(college)
                .status(CourseStatus.READY)
                .ownerId(student.getId())
                .build());
        Syllabus syllabus = syllabusRepository.save(Syllabus.builder()
                .course(course)
                .build());
        topicRepository.save(Topic.builder()
                .syllabus(syllabus)
                .chapterTitle("Sorting")
                .orderIndex(1)
                .estimatedHours(2.0)
                .importance(4)
                .build());

        // Save 3h on Monday (py=0) and 2h on Wednesday (py=2) -> avg 2.5h, rest = [1,3,4,5,6]
        userSettingsService.replaceAvailability(student.getId(), List.of(
                new AvailabilityBlockDto("MONDAY", "18:00", "21:00"),
                new AvailabilityBlockDto("WEDNESDAY", "09:00", "11:00")
        ));

        LocalDate examDate = LocalDate.now().plusDays(14);
        courseService.joinChallenge(
                course.getId(),
                student.getId(),
                examDate,
                null,
                "NORMAL",
                null,
                null,
                null,
                "FINAL",
                false
        );

        StudyPlan plan = studyPlanRepository
                .findByStudentIdAndCourseIdAndExamTypeIgnoreCase(student.getId(), course.getId(), "FINAL")
                .orElseThrow();
        assertThat(plan.getDailyHours()).isEqualTo(2.5);
        assertThat(plan.getWeekdayHoursJson()).isNotNull();
        Map<Integer, Double> saved = objectMapper.readValue(
                plan.getWeekdayHoursJson(),
                new TypeReference<Map<Integer, Double>>() {}
        );
        assertThat(saved.get(0)).isEqualTo(3.0);
        assertThat(saved.get(2)).isEqualTo(2.0);
        assertThat(saved.get(1)).isEqualTo(0.0);
        assertThat(plan.getRestWeekdays()).isEqualTo("1,3,4,5,6");

        // Explicit dailyHours on a second exam overrides saved availability
        courseService.joinChallenge(
                course.getId(),
                student.getId(),
                examDate.plusDays(7),
                4.0,
                "NORMAL",
                null,
                null,
                null,
                "MIDTERM",
                false
        );
        StudyPlan explicitPlan = studyPlanRepository
                .findByStudentIdAndCourseIdAndExamTypeIgnoreCase(student.getId(), course.getId(), "MID")
                .orElseThrow();
        assertThat(explicitPlan.getDailyHours()).isEqualTo(4.0);
        assertThat(explicitPlan.getWeekdayHoursJson()).isNull();
    }
}
