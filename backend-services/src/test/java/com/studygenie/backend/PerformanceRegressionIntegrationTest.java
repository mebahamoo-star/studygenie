package com.studygenie.backend;

import com.studygenie.backend.controller.v1.ExamController;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.entity.enums.Role;
import com.studygenie.backend.repository.*;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.security.JwtService;
import com.studygenie.backend.security.UserAccountRequestContext;
import com.studygenie.backend.service.auth.AuthService;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "spring.jpa.properties.hibernate.generate_statistics=true"
})
@ActiveProfiles("dev")
@AutoConfigureMockMvc
class PerformanceRegressionIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private EntityManagerFactory emf;
    @Autowired private UniversityRepository universityRepository;
    @Autowired private CollegeRepository collegeRepository;
    @Autowired private StudentRepository studentRepository;
    @Autowired private CourseRepository courseRepository;
    @Autowired private SyllabusRepository syllabusRepository;
    @Autowired private TopicRepository topicRepository;
    @Autowired private StudyPlanRepository studyPlanRepository;
    @Autowired private PlanTaskRepository planTaskRepository;
    @Autowired private ExamRepository examRepository;
    @Autowired private JwtService jwtService;
    @Autowired private AuthService authService;

    private record SeedResult(Long mainStudentId, String mainEmail, Long firstCourseId, Long unjoinedCourseId, Long collegeId) {}
    private record EndpointMetrics(long statements, long entityLoads, long collectionFetches, long elapsedMs) {}

    private SeedResult seedData(int numCourses, int numEnrolled, int tasksPerPlan, int numPeerExams, String tag) {
        University uni = universityRepository.save(University.builder().name("RegUni-" + tag).build());
        College col = collegeRepository.save(College.builder().name("RegCol-" + tag).university(uni).build());

        Student mainStudent = studentRepository.save(Student.builder()
                .fullName("Main Student " + tag)
                .email("reg-main-" + tag + "@test.local")
                .password("hashed")
                .university(uni)
                .collegeRef(col)
                .college(col.getName())
                .build());

        Student uploaderPeer = studentRepository.save(Student.builder()
                .fullName("Uploader Peer " + tag)
                .email("reg-uploader-" + tag + "@test.local")
                .password("hashed")
                .university(uni)
                .collegeRef(col)
                .college(col.getName())
                .build());

        List<Course> courses = new ArrayList<>();
        for (int c = 0; c < numCourses; c++) {
            Course course = courseRepository.save(Course.builder()
                    .name("RegCourse-" + tag + "-" + c)
                    .college(col)
                    .status(CourseStatus.READY)
                    .build());
            Syllabus syl = syllabusRepository.save(Syllabus.builder()
                    .course(course)
                    .uploadedBy(c < numEnrolled ? mainStudent : uploaderPeer)
                    .build());
            List<Topic> topics = new ArrayList<>();
            for (int t = 0; t < 20; t++) {
                topics.add(Topic.builder()
                        .syllabus(syl)
                        .chapterTitle("Chapter " + (t / 4 + 1) + " Topic " + t)
                        .orderIndex(t + 1)
                        .estimatedHours(1.5)
                        .contentExcerpt("Detailed academic content excerpt ".repeat(20))
                        .build());
            }
            topics = topicRepository.saveAll(topics);
            courses.add(course);

            if (c < numEnrolled) {
                mainStudent.getEnrolledCourses().add(course);
                StudyPlan plan = studyPlanRepository.save(StudyPlan.builder()
                        .student(mainStudent)
                        .course(course)
                        .examDate(LocalDate.now().plusDays(14))
                        .examType("Final")
                        .dailyHours(2.5)
                        .mode("NORMAL")
                        .build());
                List<PlanTask> tasks = new ArrayList<>();
                for (int k = 0; k < tasksPerPlan; k++) {
                    tasks.add(PlanTask.builder()
                            .studyPlan(plan)
                            .topic(topics.get(k % topics.size()))
                            .scheduledDate(LocalDate.now().plusDays(k % 14))
                            .isCompleted(k % 3 == 0)
                            .taskType("STUDY")
                            .minutes(30)
                            .build());
                }
                planTaskRepository.saveAll(tasks);
            }
        }
        mainStudent = studentRepository.save(mainStudent);

        for (int p = 0; p < numPeerExams; p++) {
            Student peer = studentRepository.save(Student.builder()
                    .fullName("RegPeer " + tag + "-" + p)
                    .email("reg-peer-" + tag + "-" + p + "@test.local")
                    .password("hashed")
                    .university(uni)
                    .collegeRef(col)
                    .college(col.getName())
                    .lastActiveAt(LocalDateTime.now().minusHours(2))
                    .build());
            Course targetCourse = courses.get(p % courses.size());
            peer.getEnrolledCourses().add(targetCourse);
            studentRepository.save(peer);
            studyPlanRepository.save(StudyPlan.builder()
                    .student(peer)
                    .course(targetCourse)
                    .examDate(LocalDate.now().plusDays(10 + (p % 5)))
                    .examType("Midterm")
                    .dailyHours(2.0)
                    .mode("NORMAL")
                    .build());
            examRepository.save(Exam.builder()
                    .student(peer)
                    .course(targetCourse.getName())
                    .courseId(targetCourse.getId())
                    .type("Midterm")
                    .date(LocalDate.now().plusDays(10 + (p % 5)))
                    .professor("Dr. Test")
                    .uploaderName("Peer " + p)
                    .build());
        }

        return new SeedResult(mainStudent.getId(), mainStudent.getEmail(), courses.get(0).getId(), courses.get(numEnrolled).getId(), col.getId());
    }

    private UsernamePasswordAuthenticationToken auth(SeedResult s) {
        return new UsernamePasswordAuthenticationToken(
                new AuthenticatedUser(s.mainStudentId(), s.mainEmail()),
                null,
                List.of(new SimpleGrantedAuthority("ROLE_USER"))
        );
    }

    private EndpointMetrics measure(String label, String url, SeedResult s) throws Exception {
        SessionFactory sf = emf.unwrap(SessionFactory.class);
        Statistics stats = sf.getStatistics();
        stats.clear();

        long t0 = System.nanoTime();
        mockMvc.perform(get(url).with(authentication(auth(s))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));
        long elapsedMs = (System.nanoTime() - t0) / 1_000_000;

        EndpointMetrics m = new EndpointMetrics(
                stats.getPrepareStatementCount(),
                stats.getEntityLoadCount(),
                stats.getCollectionFetchCount(),
                elapsedMs
        );
        System.out.printf("PERF_REGRESSION | %-40s | stmts=%3d | entities=%3d | colls=%2d | ms=%4d%n",
                label, m.statements(), m.entityLoads(), m.collectionFetches(), m.elapsedMs());
        return m;
    }

    @Test
    void queryCountsStayWithinTightBoundsAndConstantUnder2xData() throws Exception {
        String runTag = String.valueOf(System.nanoTime());
        ExamController.invalidateChallengesCache();
        SeedResult s1 = seedData(10, 6, 25, 10, "1x-" + runTag);

        EndpointMetrics challenges1xCold = measure("1x GET /api/v1/exams/challenges (cold)", "/api/v1/exams/challenges", s1);
        EndpointMetrics challenges1xWarm = measure("1x GET /api/v1/exams/challenges (warm)", "/api/v1/exams/challenges", s1);
        EndpointMetrics plan1xCold = measure("1x GET /api/v1/courses/{id}/plan (cold)", "/api/v1/courses/" + s1.firstCourseId() + "/plan", s1);
        EndpointMetrics enrolled1xCold = measure("1x GET /api/v1/courses/enrolled (cold)", "/api/v1/courses/enrolled", s1);
        EndpointMetrics dashboard1xCold = measure("1x GET /api/v1/dashboard/summary (cold)", "/api/v1/dashboard/summary", s1);

        ExamController.invalidateChallengesCache();
        SeedResult s2 = seedData(20, 12, 25, 20, "2x-" + runTag);

        EndpointMetrics challenges2xCold = measure("2x GET /api/v1/exams/challenges (cold)", "/api/v1/exams/challenges", s2);
        EndpointMetrics plan2xCold = measure("2x GET /api/v1/courses/{id}/plan (cold)", "/api/v1/courses/" + s2.firstCourseId() + "/plan", s2);
        EndpointMetrics enrolled2xCold = measure("2x GET /api/v1/courses/enrolled (cold)", "/api/v1/courses/enrolled", s2);
        EndpointMetrics dashboard2xCold = measure("2x GET /api/v1/dashboard/summary (cold)", "/api/v1/dashboard/summary", s2);

        // Tight upper bounds
        assertTrue(challenges1xCold.statements() <= 7, "challenges 1x statements expected <= 7, got " + challenges1xCold.statements());
        assertTrue(challenges1xWarm.statements() <= 2, "challenges 1x warm statements expected <= 2, got " + challenges1xWarm.statements());
        assertTrue(plan1xCold.statements() <= 5, "plan 1x statements expected <= 5, got " + plan1xCold.statements());
        assertTrue(enrolled1xCold.statements() <= 5, "enrolled 1x statements expected <= 5, got " + enrolled1xCold.statements());
        assertTrue(dashboard1xCold.statements() <= 10, "dashboard 1x statements expected <= 10, got " + dashboard1xCold.statements());

        // Constant scaling check: doubling courses, plans, tasks, and peer exams must NOT increase statement count
        assertTrue(challenges2xCold.statements() <= challenges1xCold.statements(),
                "challenges statements grew on 2x data: 1x=" + challenges1xCold.statements() + ", 2x=" + challenges2xCold.statements());
        assertTrue(plan2xCold.statements() <= plan1xCold.statements(),
                "plan statements grew on 2x data: 1x=" + plan1xCold.statements() + ", 2x=" + plan2xCold.statements());
        assertTrue(enrolled2xCold.statements() <= enrolled1xCold.statements(),
                "enrolled statements grew on 2x data: 1x=" + enrolled1xCold.statements() + ", 2x=" + enrolled2xCold.statements());
        assertTrue(dashboard2xCold.statements() <= dashboard1xCold.statements(),
                "dashboard statements grew on 2x data: 1x=" + dashboard1xCold.statements() + ", 2x=" + dashboard2xCold.statements());

        // Verify GET /api/auth/me with real JWT executes <= 1 SQL query total (no lazy loads)
        String jwt = jwtService.generateAccessToken(s1.mainStudentId(), s1.mainEmail(), Role.STUDENT);
        SessionFactory sf = emf.unwrap(SessionFactory.class);
        Statistics stats = sf.getStatistics();
        stats.clear();
        long authT0 = System.nanoTime();
        mockMvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + jwt))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.email").value(s1.mainEmail()));
        long authMs = (System.nanoTime() - authT0) / 1_000_000;
        long authStmts = stats.getPrepareStatementCount();
        System.out.printf("PERF_REGRESSION | %-40s | stmts=%3d | entities=%3d | colls=%2d | ms=%4d%n",
                "1x GET /api/auth/me (JWT)", authStmts, stats.getEntityLoadCount(), stats.getCollectionFetchCount(), authMs);
        assertTrue(authStmts <= 1, "GET /api/auth/me statements expected <= 1, got " + authStmts);
        assertNull(UserAccountRequestContext.getIfMatching(s1.mainStudentId()),
                "UserAccountRequestContext must be cleared after JWT request finishes");

        // Verify getMe works cleanly when UserAccountRequestContext is absent (non-filter/direct call)
        assertEquals(s1.mainEmail(), authService.getMeFromCurrentRequest(s1.mainStudentId()).email());

        // Verify /plan distinguishes: missing course -> 404, non-member -> 403, member without plan -> 200 empty
        mockMvc.perform(get("/api/v1/courses/999999/plan").with(authentication(auth(s1))))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/courses/" + s1.unjoinedCourseId() + "/plan").with(authentication(auth(s1))))
                .andExpect(status().isForbidden());

        Course emptyPlanCourse = courseRepository.save(Course.builder()
                .name("MemberNoPlan-" + runTag)
                .college(collegeRepository.findById(s1.collegeId()).orElseThrow())
                .status(CourseStatus.READY)
                .ownerId(s1.mainStudentId())
                .build());
        mockMvc.perform(get("/api/v1/courses/" + emptyPlanCourse.getId() + "/plan").with(authentication(auth(s1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.tasks").isArray())
                .andExpect(jsonPath("$.data.tasks").isEmpty());
    }
}
