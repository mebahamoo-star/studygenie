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
                .build());
        peerA = studentRepository.save(Student.builder()
                .fullName("Peer A")
                .email("peera@unia.edu")
                .password("hashed")
                .university(uniA)
                .build());
        peerB = studentRepository.save(Student.builder()
                .fullName("Peer B")
                .email("peerb@unib.edu")
                .password("hashed")
                .university(uniB)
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

        // Unfiltered by college_id: sees First & Final for Data Structures only
        mockMvc.perform(get("/api/v1/exams/challenges")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(2)))
                .andExpect(jsonPath("$.data[*].course_name", everyItem(is("Data Structures"))))
                .andExpect(jsonPath("$.data[*].exam_type", containsInAnyOrder("First", "Final")))
                .andExpect(jsonPath("$.data[*].has_syllabus", everyItem(is(true))));

        // Filtered by college_id = colA1 -> still 2; filtered by colA2 -> 0
        mockMvc.perform(get("/api/v1/exams/challenges")
                        .param("college_id", String.valueOf(colA1.getId()))
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(2)));

        mockMvc.perform(get("/api/v1/exams/challenges")
                        .param("college_id", String.valueOf(colA2.getId()))
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(0)));

        // Non-numeric legacy college_id does not fail with 400 type mismatch
        mockMvc.perform(get("/api/v1/exams/challenges")
                        .param("college_id", "eng-legacy")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(2)));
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

        // 3. Course with NO syllabus uploader -> uploader_id null, fallback uploader_name kept
        Course noUploaderCourse = courseRepository.save(Course.builder()
                .name("Discrete Math")
                .college(colA1)
                .status(CourseStatus.NO_SYLLABUS)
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
                // Discrete Math: uploader_id = null (no syllabus uploader), fallback uploader_name preserved
                .andExpect(jsonPath("$.data[?(@.course_name=='Discrete Math')].uploader_id", contains(nullValue())))
                .andExpect(jsonPath("$.data[?(@.course_name=='Discrete Math')].uploader_name", contains("Fallback Name")));
    }
}
