package com.studygenie.backend;

import com.studygenie.backend.config.StudentCollegeMigrator;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.*;
import com.studygenie.backend.repository.*;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.service.ai.SyllabusService;
import com.studygenie.backend.service.browse.CourseService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("dev")
@Transactional
class Stage1ChallengeAccessIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private UniversityRepository universityRepository;
    @Autowired private CollegeRepository collegeRepository;
    @Autowired private StudentRepository studentRepository;
    @Autowired private CourseRepository courseRepository;
    @Autowired private SyllabusRepository syllabusRepository;
    @Autowired private TopicRepository topicRepository;
    @Autowired private SyllabusFileRepository syllabusFileRepository;
    @Autowired private ExamRepository examRepository;
    @Autowired private StudyPlanRepository studyPlanRepository;
    @Autowired private PlanTaskRepository planTaskRepository;
    @Autowired private CourseLifecycleLogRepository lifecycleLogRepository;
    @Autowired private StudentCollegeMigrator studentCollegeMigrator;
    @Autowired private SyllabusService syllabusService;
    @Autowired private CourseService courseService;
    @Autowired private com.studygenie.backend.controller.v1.ExamController examController;

    private University uniA;
    private University uniB;
    private College colA1;
    private College colA2;
    private College colB1;

    private Student uploader;
    private Student sameColStudent;
    private Student otherColStudent;
    private Student otherUniStudent;
    private Course readyCourse;
    private Course unreadyCourse;
    private Topic sampleTopic;

    @BeforeEach
    void setup() {
        uniA = universityRepository.save(University.builder().name("Uni A " + System.nanoTime()).build());
        uniB = universityRepository.save(University.builder().name("Uni B " + System.nanoTime()).build());

        colA1 = collegeRepository.save(College.builder().name("Engineering").nameAr("الهندسة").university(uniA).build());
        colA2 = collegeRepository.save(College.builder().name("Business").nameAr("الأعمال").university(uniA).build());
        colB1 = collegeRepository.save(College.builder().name("Engineering").nameAr("الهندسة").university(uniB).build());

        uploader = saveStudent("uploader", uniA, colA1);
        sameColStudent = saveStudent("samecol", uniA, colA1);
        otherColStudent = saveStudent("othercol", uniA, colA2);
        otherUniStudent = saveStudent("otheruni", uniB, colB1);

        readyCourse = courseRepository.save(Course.builder()
                .name("Data Structures")
                .college(colA1)
                .ownerId(uploader.getId())
                .status(CourseStatus.READY)
                .build());

        Syllabus syl = syllabusRepository.save(Syllabus.builder()
                .course(readyCourse)
                .uploadedBy(uploader)
                .createdAt(LocalDateTime.now())
                .build());
        readyCourse.setSyllabus(syl);
        courseRepository.save(readyCourse);

        sampleTopic = topicRepository.save(Topic.builder()
                .syllabus(syl)
                .chapterTitle("Chapter 1: Linked Lists")
                .orderIndex(1)
                .estimatedHours(2.0)
                .contentExcerpt("Full secret explanation")
                .reviewDataJson("{\"keyPoints\":[\"O(1) head insert\",\"Pointer traversal\"]}")
                .build());

        syllabusFileRepository.save(SyllabusFile.builder()
                .courseId(readyCourse.getId())
                .fileName("syllabus.pdf")
                .contentType("application/pdf")
                .content("pdf-bytes".getBytes(StandardCharsets.UTF_8))
                .uploadedById(uploader.getId())
                .uploadedAt(LocalDateTime.now())
                .build());

        // Same course with BOTH First and Final exams
        examRepository.save(Exam.builder()
                .student(uploader)
                .courseId(readyCourse.getId())
                .course(readyCourse.getName())
                .type("First")
                .date(LocalDate.now().plusDays(7))
                .build());
        examRepository.save(Exam.builder()
                .student(uploader)
                .courseId(readyCourse.getId())
                .course(readyCourse.getName())
                .type("Final")
                .date(LocalDate.now().plusDays(30))
                .build());

        unreadyCourse = courseRepository.save(Course.builder()
                .name("Compilers")
                .college(colA1)
                .ownerId(uploader.getId())
                .status(CourseStatus.PARSING)
                .build());
        examRepository.save(Exam.builder()
                .student(uploader)
                .courseId(unreadyCourse.getId())
                .course(unreadyCourse.getName())
                .type("Final")
                .date(LocalDate.now().plusDays(14))
                .build());
    }

    private Student saveStudent(String prefix, University uni, College col) {
        return studentRepository.save(Student.builder()
                .email(prefix + "-" + System.nanoTime() + "@test.com")
                .fullName(prefix + " User")
                .password("hash")
                .university(uni)
                .collegeRef(col)
                .college(col != null ? col.getName() : null)
                .role(Role.STUDENT)
                .status(AccountStatus.ACTIVE)
                .showInCommunityLists(true)
                .build());
    }

    private UsernamePasswordAuthenticationToken auth(Student s) {
        AuthenticatedUser principal = new AuthenticatedUser(s.getId(), s.getEmail(), s.getRole());
        return new UsernamePasswordAuthenticationToken(
                principal, null, List.of(new SimpleGrantedAuthority("ROLE_" + s.getRole().name())));
    }

    @Test
    void unauthenticatedTopics_returns401() throws Exception {
        mockMvc.perform(get("/api/v1/courses/{id}/topics", readyCourse.getId()))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void sameUniversityAndCollegeNonMember_getsPreviewWithOneSample_and403OnTopicsAndFiles() throws Exception {
        mockMvc.perform(get("/api/v1/courses/{id}/preview", readyCourse.getId())
                        .with(authentication(auth(sameColStudent))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.topicTitles[0]").value("Chapter 1: Linked Lists"))
                .andExpect(jsonPath("$.data.sampleTopic.keyPoints[0]").value("O(1) head insert"))
                .andExpect(jsonPath("$.data.exams.length()").value(2));

        mockMvc.perform(get("/api/v1/courses/{id}/topics", readyCourse.getId())
                        .with(authentication(auth(sameColStudent))))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/courses/{id}/topics?preview=true", readyCourse.getId())
                        .with(authentication(auth(sameColStudent))))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/courses/{id}/files/{file}", readyCourse.getId(), "syllabus.pdf")
                        .with(authentication(auth(sameColStudent))))
                .andExpect(status().isForbidden());
    }

    @Test
    void otherCollegeOrOtherUniversity_neverSeesChallengeOrPreview() throws Exception {
        mockMvc.perform(get("/api/v1/exams/challenges")
                        .with(authentication(auth(otherColStudent))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isEmpty());

        mockMvc.perform(get("/api/v1/courses/{id}/preview", readyCourse.getId())
                        .with(authentication(auth(otherColStudent))))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/exams/challenges")
                        .with(authentication(auth(otherUniStudent))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isEmpty());

        mockMvc.perform(get("/api/v1/courses/{id}/preview", readyCourse.getId())
                        .with(authentication(auth(otherUniStudent))))
                .andExpect(status().isForbidden());
    }

    @Test
    void sameCourseFirstAndFinalAppearsOnceWithTwoExams_andUnreadyHidden_andAvgProgressHiddenBelow3() throws Exception {
        mockMvc.perform(get("/api/v1/exams/challenges")
                        .with(authentication(auth(sameColStudent))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].course_id").value(readyCourse.getId()))
                .andExpect(jsonPath("$.data[0].exams.length()").value(2))
                .andExpect(jsonPath("$.data[0].activity.average_progress_percent").doesNotExist());

        // Add 2 more enrolled students with plans/tasks -> 3+ members -> avg progress populated
        Student m2 = saveStudent("m2", uniA, colA1);
        Student m3 = saveStudent("m3", uniA, colA1);
        StudyPlan p2 = studyPlanRepository.save(StudyPlan.builder().student(m2).course(readyCourse).examDate(LocalDate.now().plusDays(10)).examType("FINAL").build());
        StudyPlan p3 = studyPlanRepository.save(StudyPlan.builder().student(m3).course(readyCourse).examDate(LocalDate.now().plusDays(10)).examType("FINAL").build());
        planTaskRepository.save(PlanTask.builder().studyPlan(p2).topic(sampleTopic).scheduledDate(LocalDate.now()).minutes(30).isCompleted(true).build());
        planTaskRepository.save(PlanTask.builder().studyPlan(p3).topic(sampleTopic).scheduledDate(LocalDate.now()).minutes(30).isCompleted(false).build());
        examController.clearChallengesCache();

        mockMvc.perform(get("/api/v1/exams/challenges")
                        .with(authentication(auth(sameColStudent))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].activity.joined_count").value(3))
                .andExpect(jsonPath("$.data[0].activity.average_progress_percent").value(50));
    }

    @Test
    void joinOnlyUnlocksContentAndHidesFromDiscover_andUnreadyNotJoinable() throws Exception {
        // Unready syllabus cannot be joined
        mockMvc.perform(post("/api/v1/courses/{id}/join", unreadyCourse.getId())
                        .with(authentication(auth(sameColStudent)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"examDate\":\"" + LocalDate.now().plusDays(14) + "\",\"joinOnly\":true}"))
                .andExpect(status().is4xxClientError());

        // Join ready course with joinOnly
        mockMvc.perform(post("/api/v1/courses/{id}/join", readyCourse.getId())
                        .with(authentication(auth(sameColStudent)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"examDate\":\"" + LocalDate.now().plusDays(7) + "\",\"examType\":\"First\",\"joinOnly\":true}"))
                .andExpect(status().isOk());

        // Now unlocked: topics and file return 200
        mockMvc.perform(get("/api/v1/courses/{id}/topics", readyCourse.getId())
                        .with(authentication(auth(sameColStudent))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].contentExcerpt").value("Full secret explanation"));

        mockMvc.perform(get("/api/v1/courses/{id}/files/{file}", readyCourse.getId(), "syllabus.pdf")
                        .with(authentication(auth(sameColStudent))))
                .andExpect(status().isOk());

        // Already-joined hidden from Discover
        mockMvc.perform(get("/api/v1/exams/challenges")
                        .with(authentication(auth(sameColStudent))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isEmpty());
    }

    @Test
    void nonMemberCannotUploadOrOverwriteFile_andOwnerCanDeleteWithAuditLog() throws Exception {
        MockMultipartFile file = new MockMultipartFile("file", "syllabus.pdf", "application/pdf", "new".getBytes());
        assertThatThrownBy(() -> syllabusService.parseAndSave(file, readyCourse.getId(), readyCourse.getName(), "en", otherColStudent.getId(), false))
                .isInstanceOf(com.studygenie.backend.exception.ForbiddenException.class);

        mockMvc.perform(delete("/api/v1/courses/{id}/files/{file}", readyCourse.getId(), "syllabus.pdf")
                        .with(authentication(auth(uploader))))
                .andExpect(status().isOk());

        assertThat(syllabusFileRepository.findByCourseIdAndFileNameIgnoreCase(readyCourse.getId(), "syllabus.pdf")).isEmpty();
        assertThat(lifecycleLogRepository.findByCourseIdOrderByCreatedAtDesc(readyCourse.getId())).isNotEmpty();
    }

    @Test
    void collegeMigration_keepsStudentsAndReportsUnmatched() {
        Student matchedAr = studentRepository.save(Student.builder()
                .email("ar-" + System.nanoTime() + "@test.com")
                .fullName("Ar User")
                .password("hash")
                .university(uniA)
                .college("الهندسة")
                .build());
        Student unmatched = studentRepository.save(Student.builder()
                .email("unmatched-" + System.nanoTime() + "@test.com")
                .fullName("Unmatched User")
                .password("hash")
                .university(uniA)
                .college("Unknown College XYZ")
                .build());

        StudentCollegeMigrator.MigrationReport report = studentCollegeMigrator.migrateStudentColleges();
        assertThat(report.matchedCount()).isGreaterThanOrEqualTo(1);
        assertThat(report.unmatched()).anyMatch(u -> u.studentId().equals(unmatched.getId()));

        Student reloadedAr = studentRepository.findById(matchedAr.getId()).orElseThrow();
        assertThat(reloadedAr.getCollegeRef()).isNotNull();
        assertThat(reloadedAr.getCollegeRef().getId()).isEqualTo(colA1.getId());

        Student reloadedUnmatched = studentRepository.findById(unmatched.getId()).orElseThrow();
        assertThat(reloadedUnmatched.getCollegeRef()).isNull();
        assertThat(reloadedUnmatched.getCollege()).isEqualTo("Unknown College XYZ");
    }
}
