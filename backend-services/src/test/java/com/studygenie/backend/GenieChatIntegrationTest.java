package com.studygenie.backend;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.client.AiEngineClient;
import com.studygenie.backend.dto.ai.GenieChatAiRequest;
import com.studygenie.backend.dto.ai.GenieChatAiResponseData;
import com.studygenie.backend.dto.ai.ResponseMeta;
import com.studygenie.backend.dto.ai.UsageMeta;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.exception.AiEngineUnavailableException;
import com.studygenie.backend.repository.*;
import com.studygenie.backend.security.JwtService;
import com.studygenie.backend.service.chat.GenieChatService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;

import static org.hamcrest.Matchers.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "jwt.secret=this-is-a-very-long-dummy-jwt-secret-for-testing-purposes-12345",
        "internal.service-token=dummy-token",
        "spring.datasource.url=jdbc:h2:mem:geniechattestdb;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "app.genie.user-daily-limit=2",
        "app.genie.course-daily-limit=4",
        "app.genie.monthly-spend-cap-usd=1.00"
})
@ActiveProfiles("test")
public class GenieChatIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private JwtService jwtService;

    @MockBean private AiEngineClient aiEngineClient;

    @Autowired private UniversityRepository universityRepository;
    @Autowired private CollegeRepository collegeRepository;
    @Autowired private CourseRepository courseRepository;
    @Autowired private SyllabusRepository syllabusRepository;
    @Autowired private TopicRepository topicRepository;
    @Autowired private StudentRepository studentRepository;
    @Autowired private ChatMessageRepository chatMessageRepository;
    @Autowired private GenieAnswerCacheRepository genieAnswerCacheRepository;
    @Autowired private GenieUsageLogRepository genieUsageLogRepository;
    @Autowired private GenieFeedbackRepository genieFeedbackRepository;
    @Autowired private GenieWrongAnswerReportRepository genieWrongAnswerReportRepository;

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
        genieWrongAnswerReportRepository.deleteAll();
        genieFeedbackRepository.deleteAll();
        genieUsageLogRepository.deleteAll();
        genieAnswerCacheRepository.deleteAll();
        chatMessageRepository.deleteAll();
        topicRepository.deleteAll();
        syllabusRepository.deleteAll();
        studentRepository.deleteAll();
        courseRepository.deleteAll();
        collegeRepository.deleteAll();
        universityRepository.deleteAll();

        University uni = universityRepository.save(University.builder().name("Genie Uni").build());
        College col = collegeRepository.save(College.builder().name("Science").university(uni).build());

        owner = studentRepository.save(Student.builder()
                .fullName("Owner Alice")
                .email("alice@genie-test.edu")
                .password("hashed")
                .build());
        member = studentRepository.save(Student.builder()
                .fullName("Member Bob")
                .email("bob@genie-test.edu")
                .password("hashed")
                .build());
        outsider = studentRepository.save(Student.builder()
                .fullName("Outsider Eve")
                .email("eve@genie-test.edu")
                .password("hashed")
                .build());

        course = courseRepository.save(Course.builder()
                .name("Physics 101")
                .college(col)
                .ownerId(owner.getId())
                .status(CourseStatus.READY)
                .build());

        owner.getEnrolledCourses().add(course);
        owner = studentRepository.save(owner);
        member.getEnrolledCourses().add(course);
        member = studentRepository.save(member);

        Syllabus syllabus = syllabusRepository.save(Syllabus.builder()
                .course(course)
                .uploadedBy(owner)
                .build());
        topic = topicRepository.save(Topic.builder()
                .syllabus(syllabus)
                .chapterTitle("Newton's Laws")
                .orderIndex(1)
                .estimatedHours(2.0)
                .contentExcerpt("F = ma relates net force, mass, and acceleration.")
                .build());

        ownerToken = jwtService.generateAccessToken(owner.getId(), owner.getEmail());
        memberToken = jwtService.generateAccessToken(member.getId(), member.getEmail());
        outsiderToken = jwtService.generateAccessToken(outsider.getId(), outsider.getEmail());
    }

    private JsonNode awaitBotReply(long parentMessageId) throws Exception {
        for (int i = 0; i < 40; i++) {
            MvcResult res = mockMvc.perform(get("/api/v1/courses/{cid}/chat/messages/{pid}/thread",
                            course.getId(), parentMessageId)
                            .header("Authorization", "Bearer " + memberToken))
                    .andExpect(status().isOk())
                    .andReturn();
            JsonNode replies = objectMapper.readTree(res.getResponse().getContentAsString())
                    .path("data").path("replies");
            for (JsonNode r : replies) {
                if ("BOT".equals(r.path("type").asText())
                        && !"THINKING".equals(r.path("botStatus").asText())) {
                    return r;
                }
            }
            Thread.sleep(50);
        }
        fail("Timed out waiting for async Genie reply");
        return null;
    }

    @Test
    void triggerParsingNonMemberRejectionAndBotSpoofGuard() throws Exception {
        assertTrue(GenieChatService.containsGenieTrigger("@Genie explain this"));
        assertTrue(GenieChatService.containsGenieTrigger("Hey @genie explain F = ma"));
        assertFalse(GenieChatService.containsGenieTrigger("bob@genie.com"));

        // Non-member rejected on quota and messages
        mockMvc.perform(get("/api/v1/courses/{cid}/chat/genie/quota", course.getId())
                        .header("Authorization", "Bearer " + outsiderToken))
                .andExpect(status().isForbidden());

        // Email containing @genie does NOT trigger Genie
        MvcResult emailRes = mockMvc.perform(post("/api/v1/courses/{cid}/chat/messages", course.getId())
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"Email me at bob@genie.com please\",\"type\":\"BOT\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.type").value("GENERAL"))
                .andReturn();

        long emailMsgId = objectMapper.readTree(emailRes.getResponse().getContentAsString())
                .path("data").path("id").asLong();
        Thread.sleep(150);
        mockMvc.perform(get("/api/v1/courses/{cid}/chat/messages/{pid}/thread", course.getId(), emailMsgId)
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.replies", hasSize(0)));

        verify(aiEngineClient, never()).askGenie(any(), any(), any());
    }

    @Test
    void genieTriggerAsyncAnswerCacheHitFeedbackReportAndModeration() throws Exception {
        when(aiEngineClient.askGenie(any(GenieChatAiRequest.class), any(), eq(course.getId()))).thenReturn(
                new GenieChatAiResponseData(
                        true,
                        "en",
                        "Net force equals mass times acceleration (F = ma).",
                        List.of(new GenieChatAiResponseData.CitationItem(
                                String.valueOf(topic.getId()), 1, "Chapter 1 / Newton's Laws")),
                        new ResponseMeta("gemini-3.5-flash-lite", "genie-chat-v1", new UsageMeta(120, 40), 80, "r1")
                )
        );

        // 1. Trigger @Genie with a topic badge
        MvcResult q1Res = mockMvc.perform(post("/api/v1/courses/{cid}/chat/messages", course.getId())
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"@Genie explain F = ma\",\"type\":\"QUESTION\",\"topicId\":" + topic.getId() + "}"))
                .andExpect(status().isOk())
                .andReturn();
        long q1Id = objectMapper.readTree(q1Res.getResponse().getContentAsString()).path("data").path("id").asLong();

        JsonNode bot1 = awaitBotReply(q1Id);
        assertEquals("ANSWERED", bot1.path("botStatus").asText());
        assertEquals("Genie", bot1.path("senderName").asText());
        assertTrue(bot1.path("cachedFromAt").isNull());
        assertEquals(topic.getId().longValue(), bot1.path("citations").get(0).path("topicId").asLong());
        long bot1Id = bot1.path("id").asLong();

        // 2. Repeated normalized question hits cache (no second AI Engine call, cachedFromAt populated)
        MvcResult q2Res = mockMvc.perform(post("/api/v1/courses/{cid}/chat/messages", course.getId())
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"  @genie   EXPLAIN   f = ma?! \",\"type\":\"GENERAL\",\"topicId\":" + topic.getId() + "}"))
                .andExpect(status().isOk())
                .andReturn();
        long q2Id = objectMapper.readTree(q2Res.getResponse().getContentAsString()).path("data").path("id").asLong();

        JsonNode bot2 = awaitBotReply(q2Id);
        assertEquals("ANSWERED", bot2.path("botStatus").asText());
        assertFalse(bot2.path("cachedFromAt").isNull());
        verify(aiEngineClient, times(1)).askGenie(any(), any(), eq(course.getId()));

        // 3. Feedback thumbs up & report wrong answer
        mockMvc.perform(post("/api/v1/courses/{cid}/chat/messages/{mid}/feedback", course.getId(), bot1Id)
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"helpful\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.thumbsUpCount").value(1))
                .andExpect(jsonPath("$.data.myFeedback").value(true));

        mockMvc.perform(post("/api/v1/courses/{cid}/chat/messages/{mid}/report-wrong", course.getId(), bot1Id)
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"Wrong formula\",\"details\":\"Example off\"}"))
                .andExpect(status().isOk());

        // 4. Genie reply cannot be marked best answer, while a human reply in the same thread CAN
        mockMvc.perform(patch("/api/v1/courses/{cid}/chat/messages/{mid}/answer", course.getId(), bot1Id)
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isBadRequest());

        MvcResult humanReplyRes = mockMvc.perform(post("/api/v1/courses/{cid}/chat/messages", course.getId())
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"Check page 12 for a worked example.\",\"type\":\"QUESTION\",\"parentId\":" + q1Id + "}"))
                .andExpect(status().isOk())
                .andReturn();
        long humanReplyId = objectMapper.readTree(humanReplyRes.getResponse().getContentAsString()).path("data").path("id").asLong();

        mockMvc.perform(patch("/api/v1/courses/{cid}/chat/messages/{mid}/answer", course.getId(), humanReplyId)
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.isAnswer").value(true));

        // Top helpers only includes human Owner Alice
        mockMvc.perform(get("/api/v1/courses/{cid}/chat/top-helpers", course.getId())
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(1)))
                .andExpect(jsonPath("$.data[0].displayName").value("Owner Alice"));

        // 5. Regular member cannot delete Genie reply; course owner can
        mockMvc.perform(delete("/api/v1/courses/{cid}/chat/messages/{mid}", course.getId(), bot1Id)
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(delete("/api/v1/courses/{cid}/chat/messages/{mid}", course.getId(), bot1Id)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk());
    }

    @Test
    void enforcesDailyUserLimitAndMonthlySpendCapAndOneClickRetry() throws Exception {
        // Test 1-click retry after failure
        when(aiEngineClient.askGenie(any(), any(), eq(course.getId())))
                .thenThrow(new AiEngineUnavailableException("Service busy"))
                .thenReturn(new GenieChatAiResponseData(
                        false,
                        "en",
                        "Not covered in this course's material. Try Q&A.",
                        List.of(),
                        new ResponseMeta("gemini-3.5-flash-lite", "genie-chat-v1", new UsageMeta(50, 20), 40, "r2")
                ));

        MvcResult qRes = mockMvc.perform(post("/api/v1/courses/{cid}/chat/messages", course.getId())
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"@Genie what is quantum gravity?\",\"type\":\"QUESTION\"}"))
                .andExpect(status().isOk())
                .andReturn();
        long qId = objectMapper.readTree(qRes.getResponse().getContentAsString()).path("data").path("id").asLong();

        JsonNode errBot = awaitBotReply(qId);
        assertEquals("ERROR", errBot.path("botStatus").asText());
        assertEquals("Genie is busy, try again", errBot.path("content").asText());
        long botId = errBot.path("id").asLong();

        // Retry succeeds
        mockMvc.perform(post("/api/v1/courses/{cid}/chat/messages/{mid}/retry", course.getId(), botId)
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk());

        JsonNode retriedBot = awaitBotReply(qId);
        assertEquals("ANSWERED", retriedBot.path("botStatus").asText());
        assertTrue(retriedBot.path("content").asText().contains("Q&A"));

        // Seed usage logs so member hits daily limit (user-daily-limit=2; 1 already logged above)
        genieUsageLogRepository.save(GenieUsageLog.builder()
                .courseId(course.getId())
                .userId(member.getId())
                .usageDate(LocalDate.now(ZoneId.of("Asia/Amman")))
                .promptTokens(100)
                .outputTokens(50)
                .estimatedCostUsd(new BigDecimal("0.001000"))
                .latencyMs(50L)
                .cacheHit(false)
                .build());

        MvcResult limitQ = mockMvc.perform(post("/api/v1/courses/{cid}/chat/messages", course.getId())
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"@Genie another uncached question\",\"type\":\"GENERAL\"}"))
                .andExpect(status().isOk())
                .andReturn();
        long limitQId = objectMapper.readTree(limitQ.getResponse().getContentAsString()).path("data").path("id").asLong();

        JsonNode limitBot = awaitBotReply(limitQId);
        assertEquals("LIMIT_REACHED", limitBot.path("botStatus").asText());
        assertEquals("You've used today's Genie questions", limitBot.path("content").asText());

        // Monthly spend cap blocks owner too
        genieUsageLogRepository.save(GenieUsageLog.builder()
                .courseId(course.getId())
                .userId(9999L)
                .usageDate(LocalDate.now(ZoneId.of("Asia/Amman")))
                .promptTokens(1000)
                .outputTokens(1000)
                .estimatedCostUsd(new BigDecimal("2.000000"))
                .latencyMs(50L)
                .cacheHit(false)
                .build());

        MvcResult capQ = mockMvc.perform(post("/api/v1/courses/{cid}/chat/messages", course.getId())
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"@Genie over budget test\",\"type\":\"GENERAL\"}"))
                .andExpect(status().isOk())
                .andReturn();
        long capQId = objectMapper.readTree(capQ.getResponse().getContentAsString()).path("data").path("id").asLong();

        JsonNode capBot = awaitBotReply(capQId);
        assertEquals("LIMIT_REACHED", capBot.path("botStatus").asText());
    }
}
