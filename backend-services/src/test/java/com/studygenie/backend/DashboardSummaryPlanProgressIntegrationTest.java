package com.studygenie.backend;

import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.repository.*;
import com.studygenie.backend.security.AuthenticatedUser;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@ActiveProfiles("dev")
@AutoConfigureMockMvc
class DashboardSummaryPlanProgressIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private UniversityRepository universityRepository;
    @Autowired private CollegeRepository collegeRepository;
    @Autowired private StudentRepository studentRepository;
    @Autowired private CourseRepository courseRepository;
    @Autowired private SyllabusRepository syllabusRepository;
    @Autowired private TopicRepository topicRepository;
    @Autowired private StudyPlanRepository studyPlanRepository;
    @Autowired private PlanTaskRepository planTaskRepository;

    private UsernamePasswordAuthenticationToken authFor(Student s) {
        return new UsernamePasswordAuthenticationToken(
                new AuthenticatedUser(s.getId(), s.getEmail()),
                null,
                List.of(new SimpleGrantedAuthority("ROLE_USER"))
        );
    }

    @Test
    void computesWholePlanTotalCompletedAndOverdueCountsExcludingCompletedAndTodayTasks() throws Exception {
        String tag = String.valueOf(System.nanoTime());
        ZoneId studentZone = ZoneId.of("Asia/Amman");
        LocalDate today = LocalDate.now(studentZone);

        University uni = universityRepository.save(University.builder().name("ProgressUni-" + tag).build());
        College col = collegeRepository.save(College.builder().name("ProgressCol-" + tag).university(uni).build());

        Student student = studentRepository.save(Student.builder()
                .fullName("Progress Student")
                .email("progress-" + tag + "@test.local")
                .password("hashed")
                .timezone("Asia/Amman")
                .university(uni)
                .collegeRef(col)
                .college(col.getName())
                .build());

        Course courseA = courseRepository.save(Course.builder()
                .name("Algorithms-" + tag)
                .college(col)
                .status(CourseStatus.READY)
                .build());
        Course courseB = courseRepository.save(Course.builder()
                .name("EmptyPlanCourse-" + tag)
                .college(col)
                .status(CourseStatus.READY)
                .build());

        student.getEnrolledCourses().add(courseA);
        student.getEnrolledCourses().add(courseB);
        student = studentRepository.save(student);

        Syllabus sylA = syllabusRepository.save(Syllabus.builder().course(courseA).uploadedBy(student).build());
        Topic topicA = topicRepository.save(Topic.builder()
                .syllabus(sylA)
                .chapterTitle("Chapter 1")
                .orderIndex(1)
                .estimatedHours(2.0)
                .contentExcerpt("Algorithms content")
                .build());

        StudyPlan planA = studyPlanRepository.save(StudyPlan.builder()
                .student(student)
                .course(courseA)
                .examDate(today.plusDays(2))
                .examType("Midterm")
                .dailyHours(2.0)
                .mode("SURVIVAL")
                .build());

        StudyPlan planB = studyPlanRepository.save(StudyPlan.builder()
                .student(student)
                .course(courseB)
                .examDate(today.plusDays(5))
                .examType("Final")
                .dailyHours(1.5)
                .mode("NORMAL")
                .build());

        planTaskRepository.saveAll(List.of(
                // 1. Far-past incomplete (outside requested week window) -> overdue
                PlanTask.builder().studyPlan(planA).topic(topicA).scheduledDate(today.minusDays(21)).isCompleted(false).taskType("STUDY").minutes(30).build(),
                // 2. Yesterday incomplete -> overdue
                PlanTask.builder().studyPlan(planA).topic(topicA).scheduledDate(today.minusDays(1)).isCompleted(false).taskType("STUDY").minutes(30).build(),
                // 3. Past completed -> counted in completedTasks, excluded from overdueTasks
                PlanTask.builder().studyPlan(planA).topic(topicA).scheduledDate(today.minusDays(2)).isCompleted(true).taskType("STUDY").minutes(30).build(),
                // 4. Today incomplete -> NOT overdue
                PlanTask.builder().studyPlan(planA).topic(topicA).scheduledDate(today).isCompleted(false).taskType("STUDY").minutes(30).build(),
                // 5. Today completed -> counted in completedTasks, NOT overdue
                PlanTask.builder().studyPlan(planA).topic(topicA).scheduledDate(today).isCompleted(true).taskType("STUDY").minutes(30).build(),
                // 6. Future incomplete (outside requested week window) -> NOT overdue
                PlanTask.builder().studyPlan(planA).topic(topicA).scheduledDate(today.plusDays(14)).isCompleted(false).taskType("STUDY").minutes(30).build()
        ));

        mockMvc.perform(get("/api/v1/dashboard/summary")
                        .param("from", today.toString())
                        .param("to", today.plusDays(6).toString())
                        .with(authentication(authFor(student))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.plans[?(@.studyPlanId == " + planA.getId() + ")].totalTasks").value(6))
                .andExpect(jsonPath("$.data.plans[?(@.studyPlanId == " + planA.getId() + ")].completedTasks").value(2))
                .andExpect(jsonPath("$.data.plans[?(@.studyPlanId == " + planA.getId() + ")].overdueTasks").value(2))
                // Only today's 2 tasks fall inside [today..today+6], confirming whole-plan counts span beyond week tasks
                .andExpect(jsonPath("$.data.plans[?(@.studyPlanId == " + planA.getId() + ")].tasks.length()").value(2))
                .andExpect(jsonPath("$.data.plans[?(@.studyPlanId == " + planB.getId() + ")].totalTasks").value(0))
                .andExpect(jsonPath("$.data.plans[?(@.studyPlanId == " + planB.getId() + ")].completedTasks").value(0))
                .andExpect(jsonPath("$.data.plans[?(@.studyPlanId == " + planB.getId() + ")].overdueTasks").value(0));
    }

    @Test
    void respectsStudentTimezoneBoundaryWhenComputingOverdueTasks() throws Exception {
        String tag = String.valueOf(System.nanoTime());
        // UTC-12 and UTC+14 are 26 hours apart, so westToday is ALWAYS strictly before eastToday
        ZoneId westZone = ZoneId.of("Etc/GMT+12");
        ZoneId eastZone = ZoneId.of("Pacific/Kiritimati");
        LocalDate westToday = LocalDate.now(westZone);
        LocalDate eastToday = LocalDate.now(eastZone);
        assertTrue(westToday.isBefore(eastToday), "Expected UTC-12 date to be strictly before UTC+14 date");

        University uni = universityRepository.save(University.builder().name("TzUni-" + tag).build());
        College col = collegeRepository.save(College.builder().name("TzCol-" + tag).university(uni).build());

        Student student = studentRepository.save(Student.builder()
                .fullName("Timezone Student")
                .email("tz-" + tag + "@test.local")
                .password("hashed")
                .timezone(westZone.getId())
                .university(uni)
                .collegeRef(col)
                .college(col.getName())
                .build());

        Course course = courseRepository.save(Course.builder()
                .name("Networks-" + tag)
                .college(col)
                .status(CourseStatus.READY)
                .build());
        student.getEnrolledCourses().add(course);
        student = studentRepository.save(student);

        Syllabus syl = syllabusRepository.save(Syllabus.builder().course(course).uploadedBy(student).build());
        Topic topic = topicRepository.save(Topic.builder()
                .syllabus(syl)
                .chapterTitle("Chapter 1")
                .orderIndex(1)
                .estimatedHours(1.0)
                .contentExcerpt("Networks content")
                .build());

        StudyPlan plan = studyPlanRepository.save(StudyPlan.builder()
                .student(student)
                .course(course)
                .examDate(eastToday.plusDays(2))
                .examType("Midterm")
                .dailyHours(1.5)
                .mode("NORMAL")
                .build());

        planTaskRepository.save(PlanTask.builder()
                .studyPlan(plan)
                .topic(topic)
                .scheduledDate(westToday)
                .isCompleted(false)
                .taskType("STUDY")
                .minutes(30)
                .build());

        // In UTC-12, westToday IS today -> not overdue
        mockMvc.perform(get("/api/v1/dashboard/summary").with(authentication(authFor(student))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.plans[0].totalTasks").value(1))
                .andExpect(jsonPath("$.data.plans[0].completedTasks").value(0))
                .andExpect(jsonPath("$.data.plans[0].overdueTasks").value(0));

        // Switch student timezone to UTC+14 where today is eastToday (> westToday) -> task is now overdue
        student.setTimezone(eastZone.getId());
        student = studentRepository.save(student);

        mockMvc.perform(get("/api/v1/dashboard/summary").with(authentication(authFor(student))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.plans[0].totalTasks").value(1))
                .andExpect(jsonPath("$.data.plans[0].completedTasks").value(0))
                .andExpect(jsonPath("$.data.plans[0].overdueTasks").value(1));
    }
}
