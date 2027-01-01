package com.studygenie.backend;

import com.studygenie.backend.client.AiEngineClient;
import com.studygenie.backend.dto.ai.ParseResponseData;
import com.studygenie.backend.dto.ai.TopicItem;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.entity.enums.Role;
import com.studygenie.backend.repository.*;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.security.JwtService;
import com.studygenie.backend.service.admin.AdminManagementService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "jwt.secret=this-is-a-very-long-dummy-jwt-secret-for-testing-purposes-12345",
        "internal.service-token=dummy-token",
        "spring.datasource.url=jdbc:h2:mem:syllabusfiletestdb;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver"
})
@ActiveProfiles("test")
public class SyllabusFileAccessIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private JwtService jwtService;
    @Autowired private UniversityRepository universityRepository;
    @Autowired private CollegeRepository collegeRepository;
    @Autowired private CourseRepository courseRepository;
    @Autowired private StudentRepository studentRepository;
    @Autowired private SyllabusRepository syllabusRepository;
    @Autowired private TopicRepository topicRepository;
    @Autowired private SyllabusFileRepository syllabusFileRepository;
    @Autowired private AdminManagementService adminManagementService;

    @MockBean
    private AiEngineClient aiEngineClient;

    private University uniA;
    private University uniB;
    private College colA;
    private College colB;
    private Course courseA;
    private Course targetCourse;
    private Student ownerStudent;
    private Student peerSameUni;
    private Student otherUniStudent;
    private String ownerToken;
    private String peerToken;
    private String otherUniToken;

    @BeforeEach
    void setup() {
        syllabusFileRepository.deleteAll();
        topicRepository.deleteAll();
        syllabusRepository.deleteAll();
        studentRepository.deleteAll();
        courseRepository.deleteAll();
        collegeRepository.deleteAll();
        universityRepository.deleteAll();

        uniA = universityRepository.save(University.builder().name("Uni Alpha").build());
        uniB = universityRepository.save(University.builder().name("Uni Beta").build());
        colA = collegeRepository.save(College.builder().name("College Alpha").university(uniA).build());
        colB = collegeRepository.save(College.builder().name("College Beta").university(uniB).build());

        ownerStudent = studentRepository.save(Student.builder()
                .fullName("Owner Student")
                .email("owner@alpha.edu")
                .password("hash")
                .university(uniA)
                .college("College Alpha")
                .role(Role.STUDENT)
                .build());
        peerSameUni = studentRepository.save(Student.builder()
                .fullName("Peer Same Uni")
                .email("peer@alpha.edu")
                .password("hash")
                .university(uniA)
                .college("College Alpha")
                .role(Role.STUDENT)
                .build());
        otherUniStudent = studentRepository.save(Student.builder()
                .fullName("Other Uni Student")
                .email("other@beta.edu")
                .password("hash")
                .university(uniB)
                .college("College Beta")
                .role(Role.STUDENT)
                .build());

        courseA = courseRepository.save(Course.builder()
                .name("Networks 101")
                .college(colA)
                .status(CourseStatus.NO_SYLLABUS)
                .ownerId(ownerStudent.getId())
                .build());
        targetCourse = courseRepository.save(Course.builder()
                .name("Networks Master")
                .college(colA)
                .status(CourseStatus.NO_SYLLABUS)
                .ownerId(ownerStudent.getId())
                .build());

        ownerToken = jwtService.generateAccessToken(ownerStudent.getId(), ownerStudent.getEmail(), ownerStudent.getRole());
        peerToken = jwtService.generateAccessToken(peerSameUni.getId(), peerSameUni.getEmail(), peerSameUni.getRole());
        otherUniToken = jwtService.generateAccessToken(otherUniStudent.getId(), otherUniStudent.getEmail(), otherUniStudent.getRole());

        when(aiEngineClient.parseSyllabus(any(), any(), anyString(), any(), any())).thenReturn(
                new ParseResponseData(
                        "Networks 101",
                        "en",
                        List.of(new TopicItem(1, "Chapter 1", null, "low", true, 2.0, 3, List.of(), List.of(), List.of(), null, "Intro")),
                        2.0,
                        List.of(),
                        "pdf",
                        5,
                        500,
                        "sha256",
                        null
                )
        );
    }

    @Test
    void uploadThenOpenReturnsBytesAndEnforcesVisibilityTiersAnd404() throws Exception {
        byte[] pdfBytes = "%PDF-1.4 sample chapter bytes".getBytes(StandardCharsets.UTF_8);
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "chapter1.pdf",
                "application/pdf",
                pdfBytes
        );

        // 1. Upload & parse by owner attaches file bytes and returns file_stored=true
        mockMvc.perform(multipart("/api/v1/syllabus/parse")
                        .file(file)
                        .param("course_id", String.valueOf(courseA.getId()))
                        .param("course_name", courseA.getName())
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.file_stored").value(true));

        // 2. Unauthenticated topics and files -> 401
        mockMvc.perform(get("/api/v1/courses/{courseId}/topics", courseA.getId()))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/courses/{courseId}/files/{fileName}", courseA.getId(), "chapter1.pdf"))
                .andExpect(status().isUnauthorized());

        // 3. Same-university non-member gets preview only; 403 on full topics, files, and upload
        mockMvc.perform(get("/api/v1/courses/{courseId}/preview", courseA.getId())
                        .header("Authorization", "Bearer " + peerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("Networks 101"))
                .andExpect(jsonPath("$.data.isMember").value(false))
                .andExpect(jsonPath("$.data.topicTitles[0]").value("Chapter 1"));

        mockMvc.perform(get("/api/v1/courses/{courseId}/topics?preview=true", courseA.getId())
                        .header("Authorization", "Bearer " + peerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].chapterTitle").value("Chapter 1"))
                .andExpect(jsonPath("$.data[0].contentExcerpt").doesNotExist())
                .andExpect(jsonPath("$.data[0].reviewDataJson").doesNotExist());

        mockMvc.perform(get("/api/v1/courses/{courseId}/topics", courseA.getId())
                        .header("Authorization", "Bearer " + peerToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/courses/{courseId}/files/{fileName}", courseA.getId(), "chapter1.pdf")
                        .header("Authorization", "Bearer " + peerToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(multipart("/api/v1/syllabus/parse")
                        .file(file)
                        .param("course_id", String.valueOf(courseA.getId()))
                        .param("course_name", courseA.getName())
                        .header("Authorization", "Bearer " + peerToken))
                .andExpect(status().isForbidden());

        // 4. Other university -> 403 on preview, topics, and file
        mockMvc.perform(get("/api/v1/courses/{courseId}/preview", courseA.getId())
                        .header("Authorization", "Bearer " + otherUniToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/courses/{courseId}/topics", courseA.getId())
                        .header("Authorization", "Bearer " + otherUniToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/courses/{courseId}/files/{fileName}", courseA.getId(), "chapter1.pdf")
                        .header("Authorization", "Bearer " + otherUniToken))
                .andExpect(status().isForbidden());

        // 5. Same-university peer joins course -> unlocks full topic content and file bytes
        mockMvc.perform(post("/api/v1/courses/{courseId}/enroll", courseA.getId())
                        .header("Authorization", "Bearer " + peerToken))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/courses/{courseId}/topics", courseA.getId())
                        .header("Authorization", "Bearer " + peerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].contentExcerpt").value("Intro"));
        mockMvc.perform(get("/api/v1/courses/{courseId}/files/{fileName}", courseA.getId(), "chapter1.pdf")
                        .header("Authorization", "Bearer " + peerToken))
                .andExpect(status().isOk())
                .andExpect(content().bytes(pdfBytes));

        // 6. Enrolled non-owner member cannot overwrite owner's uploaded file or delete it
        mockMvc.perform(multipart("/api/v1/syllabus/parse")
                        .file(file)
                        .param("course_id", String.valueOf(courseA.getId()))
                        .param("course_name", courseA.getName())
                        .header("Authorization", "Bearer " + peerToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/v1/courses/{courseId}/files/{fileName}", courseA.getId(), "chapter1.pdf")
                        .header("Authorization", "Bearer " + peerToken))
                .andExpect(status().isForbidden());

        // 7. Unknown filename -> 404 (never falls back to chapter1.pdf)
        mockMvc.perform(get("/api/v1/courses/{courseId}/files/{fileName}", courseA.getId(), "missing-chapter.pdf")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isNotFound());

        // 8. Owner can delete file -> subsequent GET returns 404
        mockMvc.perform(delete("/api/v1/courses/{courseId}/files/{fileName}", courseA.getId(), "chapter1.pdf")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/courses/{courseId}/files/{fileName}", courseA.getId(), "chapter1.pdf")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isNotFound());
    }

    @Test
    void uploadWithoutCourseIdCreatesCourseAndAttachesFileBytes() throws Exception {
        byte[] pdfBytes = "%PDF-1.4 auto-created course bytes".getBytes(StandardCharsets.UTF_8);
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "auto-course.pdf",
                "application/pdf",
                pdfBytes
        );

        when(aiEngineClient.parseSyllabus(any(), any(), anyString(), any(), any())).thenReturn(
                new ParseResponseData(
                        "Brand New Parsed Course",
                        "en",
                        List.of(new TopicItem(1, "Chapter 1", null, "low", true, 1.5, 3, List.of(), List.of(), List.of(), null, "Basics")),
                        1.5,
                        List.of(),
                        "pdf",
                        3,
                        300,
                        "sha-new",
                        null
                )
        );

        mockMvc.perform(multipart("/api/v1/syllabus/parse")
                        .file(file)
                        .param("course_name", "Brand New Parsed Course")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.file_stored").value(true));

        Course created = courseRepository.findFirstByNameIgnoreCase("Brand New Parsed Course").orElseThrow();
        SyllabusFile saved = syllabusFileRepository
                .findByCourseIdAndFileNameIgnoreCase(created.getId(), "auto-course.pdf")
                .orElseThrow();
        assertArrayEquals(pdfBytes, saved.getContent());
    }

    @Test
    void adminMergeCoursesMovesSyllabusFilesAndHandlesDuplicates() {
        byte[] sourceOnlyBytes = "source-only".getBytes(StandardCharsets.UTF_8);
        byte[] targetDupBytes = "target-dup".getBytes(StandardCharsets.UTF_8);
        byte[] sourceDupBytes = "source-dup".getBytes(StandardCharsets.UTF_8);

        syllabusFileRepository.save(SyllabusFile.builder()
                .courseId(courseA.getId())
                .fileName("ch1.pdf")
                .contentType("application/pdf")
                .content(sourceOnlyBytes)
                .uploadedAt(LocalDateTime.now())
                .build());
        syllabusFileRepository.save(SyllabusFile.builder()
                .courseId(courseA.getId())
                .fileName("shared.pdf")
                .contentType("application/pdf")
                .content(sourceDupBytes)
                .uploadedAt(LocalDateTime.now())
                .build());
        syllabusFileRepository.save(SyllabusFile.builder()
                .courseId(targetCourse.getId())
                .fileName("shared.pdf")
                .contentType("application/pdf")
                .content(targetDupBytes)
                .uploadedAt(LocalDateTime.now())
                .build());

        adminManagementService.mergeCourse(
                new AuthenticatedUser(ownerStudent.getId(), ownerStudent.getEmail(), Role.ADMIN),
                courseA.getId(),
                targetCourse.getId(),
                null
        );

        assertTrue(syllabusFileRepository.findByCourseId(courseA.getId()).isEmpty());
        SyllabusFile moved = syllabusFileRepository
                .findByCourseIdAndFileNameIgnoreCase(targetCourse.getId(), "ch1.pdf")
                .orElseThrow();
        assertArrayEquals(sourceOnlyBytes, moved.getContent());

        SyllabusFile kept = syllabusFileRepository
                .findByCourseIdAndFileNameIgnoreCase(targetCourse.getId(), "shared.pdf")
                .orElseThrow();
        assertArrayEquals(targetDupBytes, kept.getContent());
    }
}
