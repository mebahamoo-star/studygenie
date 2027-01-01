package com.studygenie.backend;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.dto.chat.SendChatMessageRequest;
import com.studygenie.backend.dto.exam.CreateExamRequest;
import com.studygenie.backend.entity.*;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.time.LocalDate;
import java.time.LocalDateTime;

import static org.hamcrest.Matchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
public class NotificationIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private StudentRepository studentRepository;
    @Autowired private CourseRepository courseRepository;
    @Autowired private UniversityRepository universityRepository;
    @Autowired private CollegeRepository collegeRepository;
    @Autowired private ChatMuteRepository chatMuteRepository;
    @Autowired private NotificationRepository notificationRepository;
    @Autowired private ExamRepository examRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private JwtService jwtService;

    private University uni;
    private College collegeA;
    private College collegeB;
    private Student accountA;
    private Student accountB;
    private Student otherCollegeStudent;
    private Course sharedCourse;
    private Course examCourse;
    private String tokenA;
    private String tokenB;
    private String tokenOther;

    @BeforeEach
    void setup() {
        notificationRepository.deleteAll();
        chatMuteRepository.deleteAll();
        examRepository.deleteAll();

        String suffix = String.valueOf(System.nanoTime());

        uni = universityRepository.save(University.builder()
                .name("Test Uni " + suffix)
                .build());
        collegeA = collegeRepository.save(College.builder()
                .name("Engineering " + suffix)
                .university(uni)
                .build());
        collegeB = collegeRepository.save(College.builder()
                .name("Medicine " + suffix)
                .university(uni)
                .build());

        accountA = studentRepository.save(Student.builder()
                .email("notif-a-" + suffix + "@test.com")
                .fullName("Account A")
                .password(passwordEncoder.encode("Pass123!"))
                .role(Role.STUDENT)
                .university(uni)
                .collegeRef(collegeA)
                .college(collegeA.getName())
                .build());

        accountB = studentRepository.save(Student.builder()
                .email("notif-b-" + suffix + "@test.com")
                .fullName("Account B")
                .password(passwordEncoder.encode("Pass123!"))
                .role(Role.STUDENT)
                .university(uni)
                .collegeRef(collegeA)
                .college(collegeA.getName())
                .build());

        otherCollegeStudent = studentRepository.save(Student.builder()
                .email("notif-c-" + suffix + "@test.com")
                .fullName("Other College")
                .password(passwordEncoder.encode("Pass123!"))
                .role(Role.STUDENT)
                .university(uni)
                .collegeRef(collegeB)
                .college(collegeB.getName())
                .build());

        sharedCourse = courseRepository.save(Course.builder()
                .name("Data Structures " + suffix)
                .ownerId(accountA.getId())
                .college(collegeA)
                .status(CourseStatus.READY)
                .build());

        examCourse = courseRepository.save(Course.builder()
                .name("Operating Systems " + suffix)
                .ownerId(accountA.getId())
                .college(collegeA)
                .status(CourseStatus.READY)
                .build());

        accountA.getEnrolledCourses().add(sharedCourse);
        accountA.getEnrolledCourses().add(examCourse);
        studentRepository.save(accountA);

        accountB.getEnrolledCourses().add(sharedCourse);
        studentRepository.save(accountB);

        tokenA = jwtService.generateAccessToken(accountA.getId(), accountA.getEmail(), accountA.getRole());
        tokenB = jwtService.generateAccessToken(accountB.getId(), accountB.getEmail(), accountB.getRole());
        tokenOther = jwtService.generateAccessToken(otherCollegeStudent.getId(), otherCollegeStudent.getEmail(), otherCollegeStudent.getRole());
    }

    @Test
    void twoAccounts_chatGroupingAndExamNotifications_andPermissionsAndDeletion() throws Exception {
        // 1. Account A sends two GENERAL messages in sharedCourse -> Account B gets 1 grouped notification (unreadCount=2)
        SendChatMessageRequest msg1 = new SendChatMessageRequest("Hello from A #1", ChatMessageType.GENERAL, null, null);
        SendChatMessageRequest msg2 = new SendChatMessageRequest("Hello from A #2", ChatMessageType.GENERAL, null, null);

        mockMvc.perform(post("/api/v1/courses/{courseId}/chat/messages", sharedCourse.getId())
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(msg1)))
                .andExpect(status().isOk());

        MvcResult secondMsgRes = mockMvc.perform(post("/api/v1/courses/{courseId}/chat/messages", sharedCourse.getId())
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(msg2)))
                .andExpect(status().isOk())
                .andReturn();
        long secondMsgId = objectMapper.readTree(secondMsgRes.getResponse().getContentAsString())
                .path("data").path("id").asLong();

        // Account A should have 0 notifications for their own messages
        mockMvc.perform(get("/api/v1/notifications")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.unreadCount", is(0)))
                .andExpect(jsonPath("$.data.notifications", hasSize(0)));

        // Account B should have 1 grouped notification with unreadCount=2
        MvcResult bNotifsRes = mockMvc.perform(get("/api/v1/notifications")
                        .header("Authorization", "Bearer " + tokenB))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.unreadCount", is(1)))
                .andExpect(jsonPath("$.data.notifications", hasSize(1)))
                .andExpect(jsonPath("$.data.notifications[0].type", is("CHAT_MESSAGE")))
                .andExpect(jsonPath("$.data.notifications[0].unreadCount", is(2)))
                .andExpect(jsonPath("$.data.notifications[0].preview", is("Hello from A #2")))
                .andExpect(jsonPath("$.data.notifications[0].available", is(true)))
                .andReturn();

        long chatNotifId = objectMapper.readTree(bNotifsRes.getResponse().getContentAsString())
                .path("data").path("notifications").get(0).path("id").asLong();

        // 2. Account A cannot mark Account B's notification as read
        mockMvc.perform(post("/api/v1/notifications/{id}/read", chatNotifId)
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isNotFound());

        // 3. Account A adds an exam for examCourse -> Account B gets EXAM_ADDED, OtherCollege does NOT
        CreateExamRequest examReq = new CreateExamRequest(
                examCourse.getName(),
                "Midterm",
                LocalDate.now().plusDays(5),
                "Account A",
                null,
                "Dr. Smith",
                examCourse.getId()
        );
        MvcResult examRes = mockMvc.perform(post("/api/v1/exams")
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(examReq)))
                .andExpect(status().isOk())
                .andReturn();
        long examId = objectMapper.readTree(examRes.getResponse().getContentAsString())
                .path("data").path("id").asLong();

        mockMvc.perform(get("/api/v1/notifications")
                        .header("Authorization", "Bearer " + tokenOther))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.notifications", hasSize(0)));

        MvcResult bAfterExam = mockMvc.perform(get("/api/v1/notifications")
                        .header("Authorization", "Bearer " + tokenB))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.unreadCount", is(2)))
                .andExpect(jsonPath("$.data.notifications", hasSize(2)))
                .andExpect(jsonPath("$.data.notifications[0].type", is("EXAM_ADDED")))
                .andExpect(jsonPath("$.data.notifications[0].sourceId", is((int) examId)))
                .andExpect(jsonPath("$.data.notifications[0].available", is(true)))
                .andReturn();

        JsonNode examNotifNode = objectMapper.readTree(bAfterExam.getResponse().getContentAsString())
                .path("data").path("notifications").get(0);
        long examNotifId = examNotifNode.path("id").asLong();

        // 4. Delete the chat message -> chat notification becomes available=false ("No longer available")
        mockMvc.perform(delete("/api/v1/courses/{courseId}/chat/messages/{messageId}", sharedCourse.getId(), secondMsgId)
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/notifications/{id}/read", chatNotifId)
                        .header("Authorization", "Bearer " + tokenB))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.notifications[0].read", is(true)))
                .andExpect(jsonPath("$.data.notifications[0].available", is(false)))
                .andExpect(jsonPath("$.data.unreadCount", is(1)));

        // 5. Mark all as read -> unreadCount=0
        mockMvc.perform(post("/api/v1/notifications/read-all")
                        .header("Authorization", "Bearer " + tokenB))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.unreadCount", is(0)));

        // 6. Muted user in course chat does not receive chat notifications
        chatMuteRepository.save(ChatMute.builder()
                .course(sharedCourse)
                .student(accountB)
                .mutedBy(accountA)
                .reason("Test mute")
                .mutedUntil(LocalDateTime.now().plusHours(1))
                .build());

        SendChatMessageRequest msg3 = new SendChatMessageRequest("While B is muted", ChatMessageType.GENERAL, null, null);
        mockMvc.perform(post("/api/v1/courses/{courseId}/chat/messages", sharedCourse.getId())
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(msg3)))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/notifications")
                        .header("Authorization", "Bearer " + tokenB))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.unreadCount", is(0)));
    }
}
