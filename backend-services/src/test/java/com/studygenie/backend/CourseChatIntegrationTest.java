package com.studygenie.backend;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.repository.*;
import com.studygenie.backend.security.JwtService;
import com.studygenie.backend.security.StompAuthChannelInterceptor;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import static org.hamcrest.Matchers.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "jwt.secret=this-is-a-very-long-dummy-jwt-secret-for-testing-purposes-12345",
        "internal.service-token=dummy-token",
        "spring.datasource.url=jdbc:h2:mem:chattestdb;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver"
})
@ActiveProfiles("test")
public class CourseChatIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private JwtService jwtService;
    @Autowired private StompAuthChannelInterceptor stompInterceptor;

    @Autowired private UniversityRepository universityRepository;
    @Autowired private CollegeRepository collegeRepository;
    @Autowired private CourseRepository courseRepository;
    @Autowired private SyllabusRepository syllabusRepository;
    @Autowired private TopicRepository topicRepository;
    @Autowired private StudentRepository studentRepository;
    @Autowired private ChatMessageRepository chatMessageRepository;
    @Autowired private ChatMuteRepository chatMuteRepository;
    @Autowired private ChatReportRepository chatReportRepository;
    @Autowired private ChatReadStateRepository chatReadStateRepository;

    private Course course;
    private Topic topic;
    private Student owner;
    private Student member;
    private Student outsider;
    private String ownerToken;
    private String memberToken;
    private String outsiderToken;

    @BeforeEach
    void setup() {
        chatReadStateRepository.deleteAll();
        chatReportRepository.deleteAll();
        chatMuteRepository.deleteAll();
        chatMessageRepository.deleteAll();
        topicRepository.deleteAll();
        syllabusRepository.deleteAll();
        studentRepository.deleteAll();
        courseRepository.deleteAll();
        collegeRepository.deleteAll();
        universityRepository.deleteAll();

        University uni = universityRepository.save(University.builder().name("Test Uni").build());
        College col = collegeRepository.save(College.builder().name("Engineering").university(uni).build());
        course = courseRepository.save(Course.builder().name("Algorithms").college(col).status(CourseStatus.READY).build());

        owner = Student.builder()
                .fullName("Owner Alice")
                .email("owner-secret@test.edu")
                .password("hashed")
                .build();
        owner.getEnrolledCourses().add(course);
        owner = studentRepository.save(owner);

        member = Student.builder()
                .fullName("Member Bob")
                .email("member-secret@test.edu")
                .password("hashed")
                .build();
        member.getEnrolledCourses().add(course);
        member = studentRepository.save(member);

        outsider = studentRepository.save(Student.builder()
                .fullName("Outsider Eve")
                .email("outsider@test.edu")
                .password("hashed")
                .build());

        Syllabus syllabus = syllabusRepository.save(Syllabus.builder()
                .course(course)
                .uploadedBy(owner)
                .build());
        topic = topicRepository.save(Topic.builder()
                .syllabus(syllabus)
                .chapterTitle("Chapter 1: Dynamic Programming")
                .orderIndex(1)
                .estimatedHours(2.0)
                .build());

        ownerToken = jwtService.generateAccessToken(owner.getId(), owner.getEmail());
        memberToken = jwtService.generateAccessToken(member.getId(), member.getEmail());
        outsiderToken = jwtService.generateAccessToken(outsider.getId(), outsider.getEmail());
    }

    @Test
    void outsiderCannotReadOrSendMessages() throws Exception {
        mockMvc.perform(get("/api/v1/courses/{id}/chat/messages", course.getId())
                        .header("Authorization", "Bearer " + outsiderToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/courses/{id}/chat/messages", course.getId())
                        .header("Authorization", "Bearer " + outsiderToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"Hello\",\"type\":\"GENERAL\"}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void memberChatQnABestAnswerModerationAndNeverExposesEmail() throws Exception {
        // Member asks a question tagged with a topic
        MvcResult qRes = mockMvc.perform(post("/api/v1/courses/{id}/chat/messages", course.getId())
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"How does DP memoization work?\",\"type\":\"QUESTION\",\"topicId\":" + topic.getId() + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.senderName").value("Member Bob"))
                .andExpect(jsonPath("$.data.topicTitle").value("Chapter 1: Dynamic Programming"))
                .andExpect(jsonPath("$.data.type").value("QUESTION"))
                .andReturn();

        String qJson = qRes.getResponse().getContentAsString();
        assertFalse(qJson.contains("member-secret@test.edu"), "Email must never be exposed in chat payload");
        long questionId = objectMapper.readTree(qJson).path("data").path("id").asLong();

        // Owner replies in thread
        MvcResult rRes = mockMvc.perform(post("/api/v1/courses/{id}/chat/messages", course.getId())
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"Cache subproblem results in a table.\",\"type\":\"QUESTION\",\"parentId\":" + questionId + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.parentId").value(questionId))
                .andReturn();
        long replyId = objectMapper.readTree(rRes.getResponse().getContentAsString()).path("data").path("id").asLong();

        // Question author marks reply as best answer
        mockMvc.perform(patch("/api/v1/courses/{id}/chat/messages/{mid}/answer", course.getId(), replyId)
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.isAnswer").value(true));

        // Top helpers lists Owner Alice with 1 accepted answer
        mockMvc.perform(get("/api/v1/courses/{id}/chat/top-helpers", course.getId())
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(1)))
                .andExpect(jsonPath("$.data[0].displayName").value("Owner Alice"))
                .andExpect(jsonPath("$.data[0].acceptedAnswers").value(1));

        // Missed messages since questionId returns the reply
        mockMvc.perform(get("/api/v1/courses/{id}/chat/messages/missed", course.getId())
                        .param("afterId", String.valueOf(questionId))
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(1)))
                .andExpect(jsonPath("$.data[0].id").value(replyId));

        // Owner pins the question
        mockMvc.perform(patch("/api/v1/courses/{id}/chat/messages/{mid}/pin", course.getId(), questionId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.pinned").value(true));

        // Owner mutes Member Bob; Bob can no longer send
        mockMvc.perform(post("/api/v1/courses/{id}/chat/mutes", course.getId())
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"studentId\":" + member.getId() + ",\"reason\":\"Spam\",\"durationMinutes\":10}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/courses/{id}/chat/messages", course.getId())
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"Am I muted?\",\"type\":\"GENERAL\"}"))
                .andExpect(status().isForbidden());

        // Owner unmutes Member Bob; Bob can delete his own question
        mockMvc.perform(delete("/api/v1/courses/{id}/chat/mutes/{sid}", course.getId(), member.getId())
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk());

        mockMvc.perform(delete("/api/v1/courses/{id}/chat/messages/{mid}", course.getId(), questionId)
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk());
    }

    @Test
    void stompInterceptorEnforcesJwtAndMembership() {
        // CONNECT without token fails
        StompHeaderAccessor noAuth = StompHeaderAccessor.create(StompCommand.CONNECT);
        noAuth.setLeaveMutable(true);
        Message<?> noAuthMsg = MessageBuilder.createMessage(new byte[0], noAuth.getMessageHeaders());
        assertThrows(AccessDeniedException.class, () -> stompInterceptor.preSend(noAuthMsg, null));

        // CONNECT with outsider token succeeds, but SUBSCRIBE to course chat fails
        StompHeaderAccessor outsiderConnect = StompHeaderAccessor.create(StompCommand.CONNECT);
        outsiderConnect.setNativeHeader("Authorization", "Bearer " + outsiderToken);
        outsiderConnect.setLeaveMutable(true);
        Message<?> outsiderConnectMsg = MessageBuilder.createMessage(new byte[0], outsiderConnect.getMessageHeaders());
        stompInterceptor.preSend(outsiderConnectMsg, null);
        assertNotNull(outsiderConnect.getUser());

        StompHeaderAccessor outsiderSub = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        outsiderSub.setUser(outsiderConnect.getUser());
        outsiderSub.setDestination("/topic/courses/" + course.getId() + "/chat");
        outsiderSub.setLeaveMutable(true);
        Message<?> outsiderSubMsg = MessageBuilder.createMessage(new byte[0], outsiderSub.getMessageHeaders());
        assertThrows(AccessDeniedException.class, () -> stompInterceptor.preSend(outsiderSubMsg, null));

        // CONNECT & SUBSCRIBE with member token succeeds
        StompHeaderAccessor memberConnect = StompHeaderAccessor.create(StompCommand.CONNECT);
        memberConnect.setNativeHeader("Authorization", "Bearer " + memberToken);
        memberConnect.setLeaveMutable(true);
        stompInterceptor.preSend(MessageBuilder.createMessage(new byte[0], memberConnect.getMessageHeaders()), null);

        StompHeaderAccessor memberSub = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        memberSub.setUser(memberConnect.getUser());
        memberSub.setDestination("/topic/courses/" + course.getId() + "/chat");
        memberSub.setLeaveMutable(true);
        assertDoesNotThrow(() -> stompInterceptor.preSend(MessageBuilder.createMessage(new byte[0], memberSub.getMessageHeaders()), null));
    }
}
