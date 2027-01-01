package com.studygenie.backend.controller.admin;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.AccountStatus;
import com.studygenie.backend.entity.enums.ChatMessageType;
import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.entity.enums.Role;
import com.studygenie.backend.repository.*;
import com.studygenie.backend.security.JwtService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "jwt.secret=this-is-a-very-long-dummy-jwt-secret-for-admin-chat-report-testing-123456",
        "internal.service-token=dummy-service-token",
        "ai.engine.internal-token=dummy-ai-token",
        "cors.allowed-origins=https://app.studygenie.local",
        "app.rate-limit.auth-per-minute=500",
        "app.rate-limit.admin-per-minute=500"
})
class AdminChatReportsIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private JwtService jwtService;
    @Autowired private PasswordEncoder passwordEncoder;

    @Autowired private StudentRepository studentRepository;
    @Autowired private UniversityRepository universityRepository;
    @Autowired private CollegeRepository collegeRepository;
    @Autowired private CourseRepository courseRepository;
    @Autowired private CourseMemberRepository courseMemberRepository;
    @Autowired private ChatMessageRepository chatMessageRepository;
    @Autowired private ChatReportRepository chatReportRepository;
    @Autowired private ChatMuteRepository chatMuteRepository;
    @Autowired private GenieWrongAnswerReportRepository genieWrongAnswerReportRepository;
    @Autowired private AdminAuditLogRepository adminAuditLogRepository;

    private Student authorStudent;
    private Student reporterOne;
    private Student reporterTwo;
    private Student moderatorUser;
    private Student adminUser;

    private String authorToken;
    private String reporterOneToken;
    private String reporterTwoToken;
    private String moderatorToken;
    private String adminToken;

    private Course course;

    @BeforeEach
    void setUp() {
        adminAuditLogRepository.deleteAll();
        chatReportRepository.deleteAll();
        genieWrongAnswerReportRepository.deleteAll();
        chatMuteRepository.deleteAll();
        chatMessageRepository.deleteAll();
        courseMemberRepository.deleteAll();
        studentRepository.deleteAll();
        courseRepository.deleteAll();
        collegeRepository.deleteAll();
        universityRepository.deleteAll();

        University uni = universityRepository.save(University.builder().name("Chat Mod Uni").build());
        College col = collegeRepository.save(College.builder().name("CS College").university(uni).build());
        course = courseRepository.save(Course.builder()
                .name("CS202 Data Structures")
                .college(col)
                .status(CourseStatus.READY)
                .build());

        authorStudent = createEnrolledStudent("Author Student", "author@studygenie.local", Role.STUDENT, uni);
        reporterOne = createEnrolledStudent("Reporter One", "rep1@studygenie.local", Role.STUDENT, uni);
        reporterTwo = createEnrolledStudent("Reporter Two", "rep2@studygenie.local", Role.STUDENT, uni);
        moderatorUser = studentRepository.save(Student.builder()
                .fullName("Chat Moderator")
                .email("chatmod@studygenie.local")
                .password(passwordEncoder.encode("Password123!"))
                .role(Role.MODERATOR)
                .status(AccountStatus.ACTIVE)
                .university(uni)
                .build());
        adminUser = studentRepository.save(Student.builder()
                .fullName("Platform Admin")
                .email("chatadmin@studygenie.local")
                .password(passwordEncoder.encode("Password123!"))
                .role(Role.ADMIN)
                .status(AccountStatus.ACTIVE)
                .university(uni)
                .build());

        authorToken = jwtService.generateAccessToken(authorStudent.getId(), authorStudent.getEmail(), Role.STUDENT);
        reporterOneToken = jwtService.generateAccessToken(reporterOne.getId(), reporterOne.getEmail(), Role.STUDENT);
        reporterTwoToken = jwtService.generateAccessToken(reporterTwo.getId(), reporterTwo.getEmail(), Role.STUDENT);
        moderatorToken = jwtService.generateAccessToken(moderatorUser.getId(), moderatorUser.getEmail(), Role.MODERATOR);
        adminToken = jwtService.generateAccessToken(adminUser.getId(), adminUser.getEmail(), Role.ADMIN);
    }

    private Student createEnrolledStudent(String name, String email, Role role, University uni) {
        Student s = studentRepository.save(Student.builder()
                .fullName(name)
                .email(email)
                .password(passwordEncoder.encode("Password123!"))
                .role(role)
                .status(AccountStatus.ACTIVE)
                .university(uni)
                .build());
        courseMemberRepository.save(CourseMember.builder()
                .courseId(course.getId())
                .studentId(s.getId())
                .build());
        return s;
    }

    @Test
    void unauthenticatedAndStudentUsersAreBlockedFromChatAndGenieReportEndpoints() throws Exception {
        mockMvc.perform(get("/api/admin/chat-reports"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/admin/genie-reports"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/admin/reports/counts"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/admin/chat-reports")
                        .header("Authorization", "Bearer " + reporterOneToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/admin/genie-reports")
                        .header("Authorization", "Bearer " + reporterOneToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(patch("/api/admin/chat-reports/1")
                        .header("Authorization", "Bearer " + reporterOneToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"RESOLVED\"}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/admin/chat-reports/1/delete-message")
                        .header("Authorization", "Bearer " + reporterOneToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/admin/chat-reports/1/mute-author")
                        .header("Authorization", "Bearer " + reporterOneToken))
                .andExpect(status().isForbidden());
    }

    @Test
    void reportedChatMessageIsGroupedPreservesSnapshotAfterDeleteAndUpdatesAuditAndCounts() throws Exception {
        ChatMessage msg = chatMessageRepository.save(ChatMessage.builder()
                .course(course)
                .sender(authorStudent)
                .content("Offensive spam message in course chat")
                .type(ChatMessageType.GENERAL)
                .build());

        // Two students report the same message
        mockMvc.perform(post("/api/v1/courses/" + course.getId() + "/chat/messages/" + msg.getId() + "/report")
                        .header("Authorization", "Bearer " + reporterOneToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"SPAM\",\"details\":\"Repeated spam\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/courses/" + course.getId() + "/chat/messages/" + msg.getId() + "/report")
                        .header("Authorization", "Bearer " + reporterTwoToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"HARASSMENT\",\"details\":\"Abusive language\"}"))
                .andExpect(status().isOk());

        // Admin list groups both reports into 1 row with reportCount = 2
        MvcResult listRes = mockMvc.perform(get("/api/admin/chat-reports")
                        .header("Authorization", "Bearer " + moderatorToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalElements").value(1))
                .andExpect(jsonPath("$.data.items[0].reportCount").value(2))
                .andExpect(jsonPath("$.data.items[0].messageContentSnapshot").value("Offensive spam message in course chat"))
                .andExpect(jsonPath("$.data.items[0].messageAuthorName").value("Author Student"))
                .andExpect(jsonPath("$.data.items[0].messageDeleted").value(false))
                .andReturn();

        JsonNode listJson = objectMapper.readTree(listRes.getResponse().getContentAsString());
        long reportId = listJson.path("data").path("items").get(0).path("id").asLong();

        // Overview & course detail reflect openChatReports = 1
        mockMvc.perform(get("/api/admin/overview")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.openChatReports").value(1));

        mockMvc.perform(get("/api/admin/courses/" + course.getId())
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.openChatReportCount").value(1));

        // Moderator soft-deletes the message -> snapshot remains visible, audit log written
        mockMvc.perform(post("/api/admin/chat-reports/" + reportId + "/delete-message")
                        .header("Authorization", "Bearer " + moderatorToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.messageDeleted").value(true))
                .andExpect(jsonPath("$.data.messageContentSnapshot").value("Offensive spam message in course chat"));

        assertThat(chatMessageRepository.findById(msg.getId()).orElseThrow().isDeleted()).isTrue();

        // Moderator mutes author -> authorMuted = true, audit log written
        mockMvc.perform(post("/api/admin/chat-reports/" + reportId + "/mute-author")
                        .header("Authorization", "Bearer " + moderatorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"durationMinutes\":60,\"reason\":\"Spamming\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.authorMuted").value(true));

        // Moderator resolves report -> audit log written, overview count drops to 0
        mockMvc.perform(patch("/api/admin/chat-reports/" + reportId)
                        .header("Authorization", "Bearer " + moderatorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"RESOLVED\",\"adminNote\":\"Message removed and author muted\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("RESOLVED"))
                .andExpect(jsonPath("$.data.adminNote").value("Message removed and author muted"));

        mockMvc.perform(get("/api/admin/overview")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.openChatReports").value(0));

        var logs = adminAuditLogRepository.findAll();
        assertThat(logs).extracting(AdminAuditLog::getAction)
                .contains("DELETE_REPORTED_CHAT_MESSAGE", "MUTE_REPORTED_CHAT_AUTHOR", "UPDATE_CHAT_REPORT");
    }

    @Test
    void reportedGenieAnswerAppearsInAdminListAndUpdatesOverviewCounts() throws Exception {
        ChatMessage botMsg = chatMessageRepository.save(ChatMessage.builder()
                .course(course)
                .sender(null)
                .content("2 + 2 = 5 according to syllabus.")
                .type(ChatMessageType.BOT)
                .build());

        mockMvc.perform(post("/api/v1/courses/" + course.getId() + "/chat/messages/" + botMsg.getId() + "/report-wrong")
                        .header("Authorization", "Bearer " + reporterOneToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"INACCURATE\",\"details\":\"Math is wrong\"}"))
                .andExpect(status().isOk());

        MvcResult res = mockMvc.perform(get("/api/admin/genie-reports")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalElements").value(1))
                .andExpect(jsonPath("$.data.items[0].messageAuthorName").value("Genie"))
                .andExpect(jsonPath("$.data.items[0].messageContentSnapshot").value("2 + 2 = 5 according to syllabus."))
                .andReturn();

        long genieReportId = objectMapper.readTree(res.getResponse().getContentAsString())
                .path("data").path("items").get(0).path("id").asLong();

        mockMvc.perform(get("/api/admin/overview")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.openGenieReports").value(1));

        mockMvc.perform(patch("/api/admin/genie-reports/" + genieReportId)
                        .header("Authorization", "Bearer " + moderatorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"RESOLVED\",\"adminNote\":\"Reviewed Genie hallucination\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("RESOLVED"));

        mockMvc.perform(get("/api/admin/overview")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.openGenieReports").value(0));

        assertThat(adminAuditLogRepository.findAll())
                .extracting(AdminAuditLog::getAction)
                .contains("UPDATE_GENIE_REPORT");
    }
}
