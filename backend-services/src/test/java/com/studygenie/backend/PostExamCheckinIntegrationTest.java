package com.studygenie.backend;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.entity.College;
import com.studygenie.backend.entity.Course;
import com.studygenie.backend.entity.Exam;
import com.studygenie.backend.entity.ExamFeedback;
import com.studygenie.backend.entity.PostExamCheckin;
import com.studygenie.backend.entity.Student;
import com.studygenie.backend.entity.Syllabus;
import com.studygenie.backend.entity.Topic;
import com.studygenie.backend.entity.University;
import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.entity.enums.PostExamCheckinStatus;
import com.studygenie.backend.entity.enums.Role;
import com.studygenie.backend.repository.CollegeRepository;
import com.studygenie.backend.repository.CourseRepository;
import com.studygenie.backend.repository.ExamFeedbackRepository;
import com.studygenie.backend.repository.ExamRepository;
import com.studygenie.backend.repository.PostExamCheckinRepository;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.repository.SyllabusRepository;
import com.studygenie.backend.repository.TopicRepository;
import com.studygenie.backend.repository.UniversityRepository;
import com.studygenie.backend.security.JwtService;
import com.studygenie.backend.service.feedback.ExamFeedbackService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
public class PostExamCheckinIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private StudentRepository studentRepository;
    @Autowired private ExamRepository examRepository;
    @Autowired private PostExamCheckinRepository checkinRepository;
    @Autowired private ExamFeedbackRepository feedbackRepository;
    @Autowired private UniversityRepository universityRepository;
    @Autowired private CollegeRepository collegeRepository;
    @Autowired private CourseRepository courseRepository;
    @Autowired private SyllabusRepository syllabusRepository;
    @Autowired private TopicRepository topicRepository;
    @Autowired private ExamFeedbackService feedbackService;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private JwtService jwtService;

    private Student userA;
    private Student userB;
    private String tokenA;
    private String tokenB;

    @BeforeEach
    void setUp() {
        checkinRepository.deleteAll();
        feedbackRepository.deleteAll();
        examRepository.deleteAll();

        String suffix = String.valueOf(System.nanoTime());
        userA = studentRepository.save(Student.builder()
                .fullName("Alice Checkin")
                .email("alice-checkin-" + suffix + "@test.edu")
                .password(passwordEncoder.encode("Pass1234!"))
                .role(Role.STUDENT)
                .timezone("Asia/Amman")
                .build());
        userB = studentRepository.save(Student.builder()
                .fullName("Bob Checkin")
                .email("bob-checkin-" + suffix + "@test.edu")
                .password(passwordEncoder.encode("Pass1234!"))
                .role(Role.STUDENT)
                .timezone("Asia/Amman")
                .build());

        tokenA = jwtService.generateAccessToken(userA.getId(), userA.getEmail(), userA.getRole());
        tokenB = jwtService.generateAccessToken(userB.getId(), userB.getEmail(), userB.getRole());
    }

    @Test
    void unauthenticatedRequestsReturn401() throws Exception {
        mockMvc.perform(get("/api/v1/exams/pending-checkin"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/v1/exams/1/checkin")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"difficulty\":\"EASY\"}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/v1/exams/1/checkin/dismiss"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void returnsOnlyMostRecentExamAndNeverFallsBackToOlderExamAfterDismiss() throws Exception {
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Amman"));
        Exam older = examRepository.save(Exam.builder()
                .student(userA)
                .course("Linear Algebra")
                .type("Midterm")
                .date(today.minusDays(2))
                .build());
        Exam recent = examRepository.save(Exam.builder()
                .student(userA)
                .course("Database Systems")
                .type("Midterm")
                .date(today.minusDays(1))
                .build());

        mockMvc.perform(get("/api/v1/exams/pending-checkin")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.examId").value(recent.getId()))
                .andExpect(jsonPath("$.data.courseName").value("Database Systems"));

        // Dismiss the most recent exam -> must write NO row to exam_feedbacks
        mockMvc.perform(post("/api/v1/exams/" + recent.getId() + "/checkin/dismiss")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.success").value(true));

        assertThat(feedbackRepository.count()).isZero();
        PostExamCheckin saved = checkinRepository.findByUserIdAndExamId(userA.getId(), recent.getId()).orElseThrow();
        assertThat(saved.getStatus()).isEqualTo(PostExamCheckinStatus.DISMISSED);

        // Fresh token (simulates re-login / second device) must still see null, NOT the older exam
        String freshTokenA = jwtService.generateAccessToken(userA.getId(), userA.getEmail(), userA.getRole());
        mockMvc.perform(get("/api/v1/exams/pending-checkin")
                        .header("Authorization", "Bearer " + freshTokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").doesNotExist());

        // Ensure older exam was never touched
        assertThat(checkinRepository.findByUserIdAndExamId(userA.getId(), older.getId())).isEmpty();
    }

    @Test
    void examOlderThanThreeDaysOrTodayReturnsNull() throws Exception {
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Amman"));
        examRepository.save(Exam.builder()
                .student(userA)
                .course("History")
                .type("Midterm")
                .date(today.minusDays(4))
                .build());
        examRepository.save(Exam.builder()
                .student(userA)
                .course("Physics")
                .type("Final")
                .date(today)
                .build());

        mockMvc.perform(get("/api/v1/exams/pending-checkin")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").doesNotExist());
    }

    @Test
    void oneTapAnswerThenAddDetailsUpsertsSingleFeedbackRowAndAllowsNullCourseId() throws Exception {
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Amman"));
        Exam examNoCourse = examRepository.save(Exam.builder()
                .student(userA)
                .course("Independent Study")
                .type("Quiz")
                .date(today.minusDays(1))
                .courseId(null)
                .build());

        // One-tap answer without courseId succeeds (no 400)
        mockMvc.perform(post("/api/v1/exams/" + examNoCourse.getId() + "/checkin")
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("difficulty", "hard"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.success").value(true));

        assertThat(feedbackRepository.count()).isEqualTo(1);
        ExamFeedback first = feedbackRepository.findByUserIdAndExamId(userA.getId(), examNoCourse.getId()).orElseThrow();
        assertThat(first.getDifficulty()).isEqualTo("HARD");
        assertThat(first.getCourseId()).isNull();

        PostExamCheckin checkin = checkinRepository.findByUserIdAndExamId(userA.getId(), examNoCourse.getId()).orElseThrow();
        assertThat(checkin.getStatus()).isEqualTo(PostExamCheckinStatus.ANSWERED);

        // Resubmit with details -> updates same row, no duplicate
        mockMvc.perform(post("/api/v1/exams/" + examNoCourse.getId() + "/checkin")
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "difficulty", "MEDIUM",
                                "hardTopicIds", List.of(10, 20),
                                "testedTopicIds", List.of(10, 30)
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.success").value(true));

        assertThat(feedbackRepository.count()).isEqualTo(1);
        ExamFeedback updated = feedbackRepository.findByUserIdAndExamId(userA.getId(), examNoCourse.getId()).orElseThrow();
        assertThat(updated.getId()).isEqualTo(first.getId());
        assertThat(updated.getDifficulty()).isEqualTo("MEDIUM");
        assertThat(updated.getHardTopicIdsJson()).isEqualTo("[10,20]");
        assertThat(updated.getTestedTopicIdsJson()).isEqualTo("[10,30]");

        // Card is gone permanently after answering
        mockMvc.perform(get("/api/v1/exams/pending-checkin")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").doesNotExist());
    }

    @Test
    void respectsUserSavedTimezoneForThreeDayWindow() throws Exception {
        // Pacific/Kiritimati (UTC+14) is always one calendar day ahead of Pacific/Honolulu (UTC-10)
        LocalDate honoluluToday = LocalDate.now(ZoneId.of("Pacific/Honolulu"));

        userA.setTimezone("Pacific/Honolulu");
        studentRepository.save(userA);
        userB.setTimezone("Pacific/Kiritimati");
        studentRepository.save(userB);

        // Exam on honoluluToday: not past in Honolulu (null), yesterday in Kiritimati (pending!)
        examRepository.save(Exam.builder()
                .student(userA)
                .course("TZ Today Exam")
                .type("Midterm")
                .date(honoluluToday)
                .build());
        Exam examB = examRepository.save(Exam.builder()
                .student(userB)
                .course("TZ Today Exam")
                .type("Midterm")
                .date(honoluluToday)
                .build());

        mockMvc.perform(get("/api/v1/exams/pending-checkin")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").doesNotExist());

        mockMvc.perform(get("/api/v1/exams/pending-checkin")
                        .header("Authorization", "Bearer " + tokenB))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.examId").value(examB.getId()));
    }

    @Test
    void pendingCheckinIncludesCourseCodeAndSyllabusTopics() throws Exception {
        String suffix = String.valueOf(System.nanoTime());
        University uni = universityRepository.save(University.builder().name("CI Uni " + suffix).build());
        College college = collegeRepository.save(College.builder().name("CS " + suffix).university(uni).build());
        Course course = courseRepository.save(Course.builder()
                .name("Operating Systems " + suffix)
                .code("CS330")
                .college(college)
                .status(CourseStatus.READY)
                .ownerId(userA.getId())
                .build());
        Syllabus syllabus = syllabusRepository.save(Syllabus.builder().course(course).build());
        Topic topic = topicRepository.save(Topic.builder()
                .syllabus(syllabus)
                .chapterTitle("Virtual Memory")
                .orderIndex(1)
                .estimatedHours(1.5)
                .importance(5)
                .build());

        LocalDate today = LocalDate.now(ZoneId.of("Asia/Amman"));
        Exam exam = examRepository.save(Exam.builder()
                .student(userA)
                .course(course.getName())
                .courseId(course.getId())
                .type("Final")
                .date(today.minusDays(1))
                .build());

        mockMvc.perform(get("/api/v1/exams/pending-checkin")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.examId").value(exam.getId()))
                .andExpect(jsonPath("$.data.courseId").value(course.getId()))
                .andExpect(jsonPath("$.data.courseCode").value("CS330"))
                .andExpect(jsonPath("$.data.topics", hasSize(1)))
                .andExpect(jsonPath("$.data.topics[0].id").value(topic.getId()))
                .andExpect(jsonPath("$.data.topics[0].title").value("Virtual Memory"))
                .andExpect(jsonPath("$.data.topics[0].estimatedMinutes").value(90));
    }

    @Test
    void enforcesOwnershipAndDifficultyValidation() throws Exception {
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Amman"));
        Exam examA = examRepository.save(Exam.builder()
                .student(userA)
                .course("Algorithms")
                .type("Midterm")
                .date(today.minusDays(1))
                .build());

        // User B cannot dismiss or submit for User A's exam
        mockMvc.perform(post("/api/v1/exams/" + examA.getId() + "/checkin/dismiss")
                        .header("Authorization", "Bearer " + tokenB))
                .andExpect(status().isNotFound());
        mockMvc.perform(post("/api/v1/exams/" + examA.getId() + "/checkin")
                        .header("Authorization", "Bearer " + tokenB)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"difficulty\":\"EASY\"}"))
                .andExpect(status().isNotFound());

        // Invalid difficulty returns 400
        mockMvc.perform(post("/api/v1/exams/" + examA.getId() + "/checkin")
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"difficulty\":\"IMPOSSIBLE\"}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void legacyCelebrationSeenPersistsPerUserWithoutWritingExamFeedback() throws Exception {
        mockMvc.perform(post("/api/enrollments/enroll_legacy_42/celebration-seen")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.success").value(true));

        assertThat(feedbackRepository.count()).isZero();
        assertThat(feedbackService.isCelebrationSeen("enroll_legacy_42", userA.getId())).isTrue();
        assertThat(feedbackService.isCelebrationSeen("enroll_legacy_42", userB.getId())).isFalse();
    }
}
