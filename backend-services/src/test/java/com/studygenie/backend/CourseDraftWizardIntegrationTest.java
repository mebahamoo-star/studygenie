package com.studygenie.backend;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.client.AiEngineClient;
import com.studygenie.backend.dto.ai.ParseResponseData;
import com.studygenie.backend.dto.ai.TopicItem;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.entity.enums.Role;
import com.studygenie.backend.exception.AiEngineUnavailableException;
import com.studygenie.backend.repository.*;
import com.studygenie.backend.security.JwtService;
import com.studygenie.backend.service.browse.CourseDraftService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import static org.hamcrest.Matchers.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "jwt.secret=this-is-a-very-long-dummy-jwt-secret-for-testing-purposes-12345",
        "internal.service-token=dummy-token",
        "spring.datasource.url=jdbc:h2:mem:draftwizarddb;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "studygenie.ai.retry-base-ms=10",
        "studygenie.course.draft-retention-days=7"
})
@ActiveProfiles("test")
public class CourseDraftWizardIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private JwtService jwtService;
    @Autowired private UniversityRepository universityRepository;
    @Autowired private CollegeRepository collegeRepository;
    @Autowired private CourseRepository courseRepository;
    @Autowired private StudentRepository studentRepository;
    @Autowired private SyllabusRepository syllabusRepository;
    @Autowired private TopicRepository topicRepository;
    @Autowired private SyllabusFileRepository syllabusFileRepository;
    @Autowired private SyllabusParseJobRepository jobRepository;
    @Autowired private ExamRepository examRepository;
    @Autowired private CourseDraftService courseDraftService;
    @Autowired private JdbcTemplate jdbcTemplate;

    @MockBean
    private AiEngineClient aiEngineClient;

    private University uni;
    private College col;
    private Student owner;
    private Student peer;
    private String ownerToken;
    private String peerToken;

    @BeforeEach
    void setup() {
        jobRepository.deleteAll();
        syllabusFileRepository.deleteAll();
        examRepository.deleteAll();
        topicRepository.deleteAll();
        syllabusRepository.deleteAll();
        studentRepository.deleteAll();
        courseRepository.deleteAll();
        collegeRepository.deleteAll();
        universityRepository.deleteAll();

        uni = universityRepository.save(University.builder().name("Wizard Uni").build());
        col = collegeRepository.save(College.builder().name("Computing College").university(uni).build());
        owner = studentRepository.save(Student.builder()
                .fullName("Draft Owner")
                .email("owner@wiz.edu")
                .password("hash")
                .university(uni)
                .college(col.getName())
                .collegeRef(col)
                .role(Role.STUDENT)
                .build());
        peer = studentRepository.save(Student.builder()
                .fullName("Peer Student")
                .email("peer@wiz.edu")
                .password("hash")
                .university(uni)
                .college(col.getName())
                .collegeRef(col)
                .role(Role.STUDENT)
                .build());

        ownerToken = jwtService.generateAccessToken(owner.getId(), owner.getEmail(), owner.getRole());
        peerToken = jwtService.generateAccessToken(peer.getId(), peer.getEmail(), peer.getRole());

        when(aiEngineClient.parseSyllabus(any(), any(), anyString(), any(), any())).thenReturn(
                new ParseResponseData(
                        "Distributed Systems",
                        "en",
                        List.of(new TopicItem(1, "Consensus & Paxos", null, "medium", true, 2.0, 4, List.of(), List.of(), List.of(), null, "Intro")),
                        List.of(),
                        2.0,
                        List.of(),
                        "pdf",
                        4,
                        400,
                        "sha",
                        null,
                        "PROBLEM_SOLVING"
                )
        );
    }

    @Test
    void draftIsInvisibleToOthersSupportsAsyncRetryTopicEditAndConfirm() throws Exception {
        // 1. Create draft
        MvcResult draftRes = mockMvc.perform(post("/api/v1/courses/drafts")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                { "name": "Distributed Systems", "code": "CS 410", "courseType": "THEORY" }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("Distributed Systems"))
                .andReturn();
        long draftId = objectMapper.readTree(draftRes.getResponse().getContentAsString()).path("data").path("id").asLong();

        // 2. Draft is invisible to peer in listings, similar search, and direct access
        mockMvc.perform(get("/api/v1/colleges/{collegeId}/courses", col.getId()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.id==" + draftId + ")]", hasSize(0)));

        mockMvc.perform(get("/api/v1/courses/similar")
                        .param("name", "Distributed")
                        .header("Authorization", "Bearer " + peerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(0)));

        mockMvc.perform(get("/api/v1/courses/{courseId}/topics", draftId)
                        .header("Authorization", "Bearer " + peerToken))
                .andExpect(status().isForbidden());

        // 3. Upload file with 503 busy error -> CourseDraftAsyncRunner does NOT retry AI errors (single-layer retries live in AI engine)
        AtomicInteger attempts = new AtomicInteger(0);
        when(aiEngineClient.parseSyllabus(any(), any(), anyString(), any(), any())).thenAnswer(inv -> {
            attempts.incrementAndGet();
            throw new AiEngineUnavailableException("Service busy, try again");
        });

        MockMultipartFile failFile = new MockMultipartFile(
                "file", "ch1_fail.pdf", "application/pdf", "%PDF-1.4 fail content".getBytes(StandardCharsets.UTF_8));

        MvcResult failUploadRes = mockMvc.perform(multipart("/api/v1/courses/drafts/{courseId}/files", draftId)
                        .file(failFile)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.fileStored").value(true))
                .andReturn();
        long failJobId = objectMapper.readTree(failUploadRes.getResponse().getContentAsString()).path("data").path("id").asLong();

        String failStatus = "";
        for (int i = 0; i < 30; i++) {
            MvcResult st = mockMvc.perform(get("/api/v1/courses/drafts/{courseId}/files/{jobId}/status", draftId, failJobId)
                            .header("Authorization", "Bearer " + ownerToken))
                    .andExpect(status().isOk())
                    .andReturn();
            failStatus = objectMapper.readTree(st.getResponse().getContentAsString()).path("data").path("status").asText();
            if ("READY".equals(failStatus) || "FAILED".equals(failStatus)) break;
            Thread.sleep(50);
        }
        assertEquals("FAILED", failStatus);
        assertEquals(1, attempts.get(), "CourseDraftAsyncRunner must not retry AI errors");

        // 3b. Upload valid file -> succeeds and populates topics
        org.mockito.Mockito.doReturn(new ParseResponseData(
                "Distributed Systems",
                "en",
                List.of(new TopicItem(1, "Consensus & Paxos", null, "medium", true, 2.0, 4, List.of(), List.of(), List.of(), null, "Intro")),
                List.of(),
                2.0,
                List.of(),
                "pdf",
                4,
                400,
                "sha",
                null,
                "PROBLEM_SOLVING"
        )).when(aiEngineClient).parseSyllabus(any(), any(), anyString(), any(), any());

        MockMultipartFile file = new MockMultipartFile(
                "file", "ch1.pdf", "application/pdf", "%PDF-1.4 content".getBytes(StandardCharsets.UTF_8));

        MvcResult uploadRes = mockMvc.perform(multipart("/api/v1/courses/drafts/{courseId}/files", draftId)
                        .file(file)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.fileStored").value(true))
                .andReturn();
        long jobId = objectMapper.readTree(uploadRes.getResponse().getContentAsString()).path("data").path("id").asLong();

        // Poll until READY
        String jobStatus = "";
        for (int i = 0; i < 30; i++) {
            MvcResult st = mockMvc.perform(get("/api/v1/courses/drafts/{courseId}/files/{jobId}/status", draftId, jobId)
                            .header("Authorization", "Bearer " + ownerToken))
                    .andExpect(status().isOk())
                    .andReturn();
            jobStatus = objectMapper.readTree(st.getResponse().getContentAsString()).path("data").path("status").asText();
            if ("READY".equals(jobStatus) || "FAILED".equals(jobStatus)) break;
            Thread.sleep(50);
        }
        assertEquals("READY", jobStatus);

        // 4. Reopen draft & rename topic in Step 3
        MvcResult cur = mockMvc.perform(get("/api/v1/courses/drafts/current")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.topics", hasSize(1)))
                .andReturn();
        long topicId = objectMapper.readTree(cur.getResponse().getContentAsString())
                .path("data").path("topics").get(0).path("id").asLong();

        mockMvc.perform(patch("/api/v1/courses/drafts/{courseId}/topics/{topicId}", draftId, topicId)
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                { "title": "Raft & Paxos" }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.chapterTitle").value("Raft & Paxos"));

        // 5. Confirm draft -> becomes READY and enrolls student once
        mockMvc.perform(post("/api/v1/courses/drafts/{courseId}/confirm", draftId)
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                { "name": "Distributed Systems", "code": "CS 410", "courseType": "PROBLEM_SOLVING" }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("READY"));

        assertEquals(CourseStatus.READY, courseRepository.findById(draftId).orElseThrow().getStatus());
        assertEquals(1L, studentRepository.countEnrolledStudentsByCourseId(draftId));

        // 6. Duplicate name rejected at API level (409) and similar-name endpoint finds it
        mockMvc.perform(post("/api/v1/courses/drafts")
                        .header("Authorization", "Bearer " + peerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                { "name": "distributed systems" }
                                """))
                .andExpect(status().isConflict());

        mockMvc.perform(get("/api/v1/courses/similar")
                        .param("name", "Distributd Systms")
                        .header("Authorization", "Bearer " + peerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].name").value("Distributed Systems"));
    }

    @Test
    void cancelDraftRemovesDraftAndFilesAndCleanupDeletesOnlyExpiredDrafts() throws Exception {
        // Create and cancel draft
        MvcResult d1 = mockMvc.perform(post("/api/v1/courses/drafts")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                { "name": "Temp Course" }
                                """))
                .andExpect(status().isOk())
                .andReturn();
        long tempId = objectMapper.readTree(d1.getResponse().getContentAsString()).path("data").path("id").asLong();

        MockMultipartFile file = new MockMultipartFile(
                "file", "temp.pdf", "application/pdf", "%PDF-1.4 temp".getBytes(StandardCharsets.UTF_8));
        mockMvc.perform(multipart("/api/v1/courses/drafts/{courseId}/files", tempId)
                        .file(file)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk());

        mockMvc.perform(delete("/api/v1/courses/drafts/{courseId}", tempId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk());
        assertTrue(courseRepository.findById(tempId).isEmpty());
        assertTrue(syllabusFileRepository.findByCourseId(tempId).isEmpty());

        // Cleanup: expired draft deleted, fresh draft kept
        Course expiredDraft = courseRepository.save(Course.builder()
                .name("Expired Draft")
                .college(col)
                .status(CourseStatus.DRAFT)
                .ownerId(owner.getId())
                .build());
        jdbcTemplate.update("UPDATE courses SET created_at = ? WHERE id = ?",
                LocalDateTime.now().minusDays(10), expiredDraft.getId());

        Course freshDraft = courseRepository.save(Course.builder()
                .name("Fresh Draft")
                .college(col)
                .status(CourseStatus.DRAFT)
                .ownerId(peer.getId())
                .build());

        int deletedCount = courseDraftService.cleanupExpiredDrafts();
        assertEquals(1, deletedCount);
        assertTrue(courseRepository.findById(expiredDraft.getId()).isEmpty());
        assertTrue(courseRepository.findById(freshDraft.getId()).isPresent());
    }
}
