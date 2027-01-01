package com.studygenie.backend;

import com.studygenie.backend.controller.v1.ExamController;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.repository.*;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.security.JwtService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import static org.hamcrest.Matchers.*;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "jwt.secret=this-is-a-very-long-dummy-jwt-secret-for-testing-purposes-12345",
        "internal.service-token=dummy-token",
        "spring.datasource.url=jdbc:h2:mem:challengestestdb;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver"
})
@ActiveProfiles("test")
public class ExamChallengesIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ExamController examController;
    @Autowired private JwtService jwtService;
    @Autowired private UniversityRepository universityRepository;
    @Autowired private CollegeRepository collegeRepository;
    @Autowired private CourseRepository courseRepository;
    @Autowired private StudentRepository studentRepository;
    @Autowired private ExamRepository examRepository;
    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private CollegeRepository collegeRepoForUnit;
    @Autowired private CourseRepository courseRepoForUnit;
    @Autowired private SyllabusRepository syllabusRepository;
    @Autowired private TopicRepository topicRepository;
    @Autowired private StudyPlanRepository studyPlanRepository;

    private University uniA;
    private University uniB;
    private College colA1;
    private College colA2;
    private College colB1;
    private Course courseA1;
    private Course courseB1;
    private Student studentA;
    private Student peerA;
    private Student peerB;
    private String tokenA;

    @BeforeEach
    void setup() {
        examController.clearChallengesCache();
        examRepository.deleteAll();
        syllabusRepository.deleteAll();
        studentRepository.deleteAll();
        courseRepository.deleteAll();
        collegeRepository.deleteAll();
        universityRepository.deleteAll();

        uniA = universityRepository.save(University.builder().name("University A").build());
        uniB = universityRepository.save(University.builder().name("University B").build());

        colA1 = collegeRepository.save(College.builder().name("Engineering").university(uniA).build());
        colA2 = collegeRepository.save(College.builder().name("Medicine").university(uniA).build());
        colB1 = collegeRepository.save(College.builder().name("Science").university(uniB).build());

        courseA1 = courseRepository.save(Course.builder()
                .name("Data Structures")
                .college(colA1)
                .status(CourseStatus.READY)
                .build());
        courseB1 = courseRepository.save(Course.builder()
                .name("Organic Chemistry")
                .college(colB1)
                .status(CourseStatus.READY)
                .build());

        studentA = studentRepository.save(Student.builder()
                .fullName("Student A")
                .email("studenta@unia.edu")
                .password("hashed")
                .university(uniA)
                .college(colA1.getName())
                .collegeRef(colA1)
                .build());
        peerA = studentRepository.save(Student.builder()
                .fullName("Peer A")
                .email("peera@unia.edu")
                .password("hashed")
                .university(uniA)
                .college(colA1.getName())
                .collegeRef(colA1)
                .build());
        peerB = studentRepository.save(Student.builder()
                .fullName("Peer B")
                .email("peerb@unib.edu")
                .password("hashed")
                .university(uniB)
                .college(colB1.getName())
                .collegeRef(colB1)
                .build());

        tokenA = jwtService.generateAccessToken(studentA.getId(), studentA.getEmail());
    }

    @Test
    void unauthenticatedChallengesRejected() throws Exception {
        mockMvc.perform(get("/api/v1/exams/challenges"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void peerExamsSameUniAppearSeparateByTypeOwnAndDifferentUniAndPastExcludedAndNullCourseSafe() throws Exception {
        LocalDate future1 = LocalDate.now().plusDays(10);
        LocalDate future2 = LocalDate.now().plusDays(25);
        LocalDate past = LocalDate.now().minusDays(3);

        // Peer A in same university: First & Final for Data Structures -> both appear separately
        examRepository.save(Exam.builder()
                .student(peerA)
                .course("Data Structures")
                .courseId(courseA1.getId())
                .type("First")
                .date(future1)
                .uploaderName("Peer A")
                .build());
        examRepository.save(Exam.builder()
                .student(peerA)
                .course("Data Structures")
                .courseId(courseA1.getId())
                .type("Final")
                .date(future2)
                .uploaderName("Peer A")
                .build());

        // Peer A past exam -> must be hidden
        examRepository.save(Exam.builder()
                .student(peerA)
                .course("Old Course")
                .type("Final")
                .date(past)
                .uploaderName("Peer A")
                .build());

        // Blank course_name rows inserted directly -> skipped safely without NPE
        jdbcTemplate.update(
                "INSERT INTO exams (student_id, course_name, exam_type, exam_date, created_at) VALUES (?, ?, ?, ?, ?)",
                studentA.getId(), "   ", "Final", future1, LocalDateTime.now());
        jdbcTemplate.update(
                "INSERT INTO exams (student_id, course_name, exam_type, exam_date, created_at) VALUES (?, ?, ?, ?, ?)",
                peerA.getId(), "   ", "Final", future1, LocalDateTime.now());

        // Peer B in different university -> excluded
        examRepository.save(Exam.builder()
                .student(peerB)
                .course("Organic Chemistry")
                .courseId(courseB1.getId())
                .type("Midterm")
                .date(future1)
                .uploaderName("Peer B")
                .build());

        // Grouped by course: 1 challenge for Data Structures containing both First & Final exams
        mockMvc.perform(get("/api/v1/exams/challenges")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(1)))
                .andExpect(jsonPath("$.data[0].course_name").value("Data Structures"))
                .andExpect(jsonPath("$.data[0].exams[*].exam_type", containsInAnyOrder("First", "Final")))
                .andExpect(jsonPath("$.data[0].has_syllabus").value(true));

        // Client-supplied college_id (even colA2 or legacy string) is ignored; uses studentA's own college (colA1)
        mockMvc.perform(get("/api/v1/exams/challenges")
                        .param("college_id", String.valueOf(colA1.getId()))
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(1)));

        mockMvc.perform(get("/api/v1/exams/challenges")
                        .param("college_id", String.valueOf(colA2.getId()))
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(1)));

        // Non-numeric legacy college_id does not fail with 400 type mismatch
        mockMvc.perform(get("/api/v1/exams/challenges")
                        .param("college_id", "eng-legacy")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(1)));
    }

    @Test
    void nullCourseOnExamDoesNotThrowNpe() {
        ExamRepository mockExamRepo = mock(ExamRepository.class);
        StudentRepository mockStudentRepo = mock(StudentRepository.class);
        Student plainStudent = Student.builder()
                .id(1001L)
                .fullName("Student A")
                .email("plain@unia.edu")
                .password("x")
                .university(uniA)
                .college(colA1.getName())
                .collegeRef(colA1)
                .build();
        when(mockStudentRepo.findById(1001L)).thenReturn(java.util.Optional.of(plainStudent));

        Exam ownNullExam = new Exam();
        ownNullExam.setId(901L);
        ownNullExam.setStudent(plainStudent);
        ownNullExam.setCourse(null);
        ownNullExam.setType("Final");
        ownNullExam.setDate(LocalDate.now().plusDays(5));

        Exam peerNullExam = new Exam();
        peerNullExam.setId(902L);
        peerNullExam.setStudent(peerA);
        peerNullExam.setCourse(null);
        peerNullExam.setType("Final");
        peerNullExam.setDate(LocalDate.now().plusDays(5));

        when(mockExamRepo.findByStudentIdOrderByDateAsc(1001L)).thenReturn(List.of(ownNullExam));
        when(mockExamRepo.findUpcomingChallengesByUniversity(any(), any(), any(), any()))
                .thenReturn(List.of(peerNullExam));

        ExamController controller = new ExamController(
                mockExamRepo,
                mockStudentRepo,
                courseRepoForUnit,
                collegeRepoForUnit,
                syllabusRepository,
                topicRepository,
                studyPlanRepository
        );
        assertDoesNotThrow(() -> controller.getCommunityChallenges(
                new AuthenticatedUser(1001L, "plain@unia.edu"),
                null,
                0,
                20
        ));
    }

    @Test
    void uploaderIdComesFromSyllabusUploadedByAndRespectsUniversityBoundary() throws Exception {
        LocalDate future = LocalDate.now().plusDays(15);

        // 1. Course with Syllabus.uploadedBy = peerA (same uni) and spoofed Exam.uploaderName
        syllabusRepository.save(Syllabus.builder()
                .course(courseA1)
                .uploadedBy(peerA)
                .build());
        examRepository.save(Exam.builder()
                .student(peerA)
                .course("Data Structures")
                .courseId(courseA1.getId())
                .type("Midterm")
                .date(future)
                .uploaderName("Spoofed Name")
                .build());

        // 2. Course in uniA whose Syllabus.uploadedBy = peerB (different university!) -> uploader_id must be null & generic name
        Course crossUniUploaderCourse = courseRepository.save(Course.builder()
                .name("Linear Algebra")
                .college(colA1)
                .status(CourseStatus.READY)
                .build());
        syllabusRepository.save(Syllabus.builder()
                .course(crossUniUploaderCourse)
                .uploadedBy(peerB)
                .build());
        examRepository.save(Exam.builder()
                .student(peerA)
                .course("Linear Algebra")
                .courseId(crossUniUploaderCourse.getId())
                .type("Final")
                .date(future.plusDays(5))
                .uploaderName("Spoofed Cross Uni")
                .build());

        // 3. Course with NO syllabus uploader -> uploader_id null
        Course noUploaderCourse = courseRepository.save(Course.builder()
                .name("Discrete Math")
                .college(colA1)
                .status(CourseStatus.READY)
                .build());
        syllabusRepository.save(Syllabus.builder()
                .course(noUploaderCourse)
                .uploadedBy(null)
                .build());
        examRepository.save(Exam.builder()
                .student(peerA)
                .course("Discrete Math")
                .courseId(noUploaderCourse.getId())
                .type("First")
                .date(future.plusDays(10))
                .uploaderName("Fallback Name")
                .build());

        mockMvc.perform(get("/api/v1/exams/challenges")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(3)))
                // Data Structures: uploader_id = peerA.id, uploader_name = Peer A (not Spoofed Name)
                .andExpect(jsonPath("$.data[?(@.course_name=='Data Structures')].uploader_id", contains(peerA.getId().intValue())))
                .andExpect(jsonPath("$.data[?(@.course_name=='Data Structures')].uploader_name", contains("Peer A")))
                // Linear Algebra: uploader_id = null (different university), uploader_name = Peer Student
                .andExpect(jsonPath("$.data[?(@.course_name=='Linear Algebra')].uploader_id", contains(nullValue())))
                .andExpect(jsonPath("$.data[?(@.course_name=='Linear Algebra')].uploader_name", contains("Peer Student")))
                // Discrete Math: uploader_id = null (no syllabus uploader)
                .andExpect(jsonPath("$.data[?(@.course_name=='Discrete Math')].uploader_id", contains(nullValue())));
    }

    @Test
    void scopeDiscoverVsAllStaleCollegeIdProfileIncompleteAndSameNameDifferentCourseId() throws Exception {
        LocalDate todayAmman = LocalDate.now(java.time.ZoneId.of("Asia/Amman"));
        courseA1.setStatus(CourseStatus.READY);
        courseA1 = courseRepository.save(courseA1);

        Course enrolledCourse = courseRepository.save(Course.builder()
                .name("Calculus II")
                .college(colA1)
                .status(CourseStatus.READY)
                .build());
        Course otherSameNameCourse = courseRepository.save(Course.builder()
                .name("Algorithms")
                .college(colA1)
                .status(CourseStatus.READY)
                .build());
        Course differentCollegeSameName = courseRepository.save(Course.builder()
                .name("Algorithms")
                .college(colA2)
                .status(CourseStatus.READY)
                .build());

        // Viewer has an exam for `differentCollegeSameName` (different courseId!) and is enrolled in `enrolledCourse`
        studentA.getEnrolledCourses().add(enrolledCourse);
        studentA.setTimezone("Asia/Amman");
        studentRepository.save(studentA);
        examRepository.save(Exam.builder()
                .student(studentA)
                .course("Algorithms")
                .courseId(differentCollegeSameName.getId())
                .type("Midterm")
                .date(todayAmman.plusDays(4))
                .build());

        // Peer exams: today's exam on courseA1, enrolledCourse, and otherSameNameCourse
        examRepository.save(Exam.builder()
                .student(peerA)
                .course("Data Structures")
                .courseId(courseA1.getId())
                .type("First")
                .date(todayAmman)
                .build());
        examRepository.save(Exam.builder()
                .student(peerA)
                .course("Calculus II")
                .courseId(enrolledCourse.getId())
                .type("Midterm")
                .date(todayAmman.plusDays(3))
                .build());
        examRepository.save(Exam.builder()
                .student(peerA)
                .course("Algorithms")
                .courseId(otherSameNameCourse.getId())
                .type("Final")
                .date(todayAmman.plusDays(6))
                .build());

        // 1. scope=discover with stale college_id=999999 -> ignores stale id, excludes Calculus II (joined),
        //    includes today's exam (Data Structures) and Algorithms (different courseId so NOT marked joined)
        mockMvc.perform(get("/api/v1/exams/challenges")
                        .param("scope", "discover")
                        .param("college_id", "999999")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(2)))
                .andExpect(jsonPath("$.data[*].course_name", containsInAnyOrder("Data Structures", "Algorithms")));

        // 2. scope=all includes Calculus II with is_joined=true, plus Data Structures and Algorithms with is_joined=false
        mockMvc.perform(get("/api/v1/exams/challenges")
                        .param("scope", "all")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(3)))
                .andExpect(jsonPath("$.data[?(@.course_name=='Calculus II')].is_joined", contains(true)))
                .andExpect(jsonPath("$.data[?(@.course_name=='Algorithms')].is_joined", contains(false)));

        // 3. Student without a college -> 400 PROFILE_INCOMPLETE
        Student noCollegeStudent = studentRepository.save(Student.builder()
                .fullName("No College")
                .email("nocol@unia.edu")
                .password("hash")
                .university(uniA)
                .college(null)
                .build());
        String noCollegeToken = jwtService.generateAccessToken(
                noCollegeStudent.getId(), noCollegeStudent.getEmail(), noCollegeStudent.getRole());

        mockMvc.perform(get("/api/v1/exams/challenges")
                        .header("Authorization", "Bearer " + noCollegeToken))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errorCode").value("PROFILE_INCOMPLETE"));
    }

    @Test
    void asiaAmmanMidnightBoundaryHidesYesterdayAndShowsToday() throws Exception {
        courseA1.setStatus(CourseStatus.READY);
        courseA1 = courseRepository.save(courseA1);
        studentA.setTimezone("Asia/Amman");
        studentRepository.save(studentA);

        // 2026-12-16T21:30:00Z == 2026-12-17 00:30:00 in Asia/Amman (UTC+3)
        java.time.Clock fixedAmmanMidnight = java.time.Clock.fixed(
                java.time.Instant.parse("2026-12-16T21:30:00Z"),
                java.time.ZoneOffset.UTC
        );
        org.springframework.test.util.ReflectionTestUtils.setField(examController, "clock", fixedAmmanMidnight);
        try {
            Course pastCourse = courseRepository.save(Course.builder()
                    .name("Past Amman Course")
                    .college(colA1)
                    .status(CourseStatus.READY)
                    .build());
            examRepository.save(Exam.builder()
                    .student(peerA)
                    .course("Past Amman Course")
                    .courseId(pastCourse.getId())
                    .type("First")
                    .date(LocalDate.of(2026, 12, 16))
                    .build());
            examRepository.save(Exam.builder()
                    .student(peerA)
                    .course("Data Structures")
                    .courseId(courseA1.getId())
                    .type("Midterm")
                    .date(LocalDate.of(2026, 12, 17))
                    .build());

            mockMvc.perform(get("/api/v1/exams/challenges")
                            .param("scope", "discover")
                            .header("Authorization", "Bearer " + tokenA))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data", hasSize(1)))
                    .andExpect(jsonPath("$.data[0].course_name").value("Data Structures"));
        } finally {
            org.springframework.test.util.ReflectionTestUtils.setField(examController, "clock", null);
        }
    }
}
