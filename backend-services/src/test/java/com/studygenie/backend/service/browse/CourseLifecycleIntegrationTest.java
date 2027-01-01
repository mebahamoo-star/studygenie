package com.studygenie.backend.service.browse;

import com.studygenie.backend.dto.browse.CourseDto;
import com.studygenie.backend.dto.chat.ChatPageDto;
import com.studygenie.backend.dto.chat.SendChatMessageRequest;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.*;
import com.studygenie.backend.exception.ConflictException;
import com.studygenie.backend.exception.ForbiddenException;
import com.studygenie.backend.repository.*;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.service.chat.CourseChatService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest
@ActiveProfiles("dev")
@Transactional
class CourseLifecycleIntegrationTest {

    @Autowired private CourseService courseService;
    @Autowired private CourseLifecycleService lifecycleService;
    @Autowired private CourseChatService chatService;
    @Autowired private CourseRepository courseRepository;
    @Autowired private CollegeRepository collegeRepository;
    @Autowired private UniversityRepository universityRepository;
    @Autowired private StudentRepository studentRepository;
    @Autowired private StudyPlanRepository studyPlanRepository;
    @Autowired private CourseLifecycleLogRepository lifecycleLogRepository;

    private College college;
    private Student owner;
    private Student member;

    @BeforeEach
    void setup() {
        University uni = universityRepository.save(University.builder().name("Test Uni").build());
        college = collegeRepository.save(College.builder().name("Test College").university(uni).build());

        owner = studentRepository.save(Student.builder()
                .email("owner-" + System.nanoTime() + "@test.com")
                .fullName("Mohammed")
                .password("hash")
                .role(Role.STUDENT)
                .status(AccountStatus.ACTIVE)
                .build());

        member = studentRepository.save(Student.builder()
                .email("member-" + System.nanoTime() + "@test.com")
                .fullName("Alice Member")
                .password("hash")
                .role(Role.STUDENT)
                .status(AccountStatus.ACTIVE)
                .build());
    }

    @Test
    void leaveCourse_keepsChatAsFormerMember_andRespectsKeepPlansFlag() {
        CourseDto created = courseService.createCourse(college.getId(), "Algorithms 101", CourseType.THEORY, owner.getId());
        courseService.enrollCourse(member.getId(), created.id());

        Course course = courseRepository.findById(created.id()).orElseThrow();
        studyPlanRepository.save(StudyPlan.builder()
                .student(member)
                .course(course)
                .examDate(LocalDate.now().plusDays(14))
                .examType("FINAL")
                .build());

        chatService.sendMessage(
                created.id(),
                new AuthenticatedUser(member.getId(), member.getEmail(), Role.STUDENT),
                new SendChatMessageRequest("Hello classmates!", ChatMessageType.GENERAL, null, null)
        );

        // Leave and keep plans
        lifecycleService.leaveCourse(created.id(), member.getId(), true);
        assertThat(studyPlanRepository.findByStudentIdAndCourseId(member.getId(), created.id())).isPresent();

        // Owner views chat -> former member's message still exists and shows "Former member"
        ChatPageDto page = chatService.getMessages(
                created.id(),
                new AuthenticatedUser(owner.getId(), owner.getEmail(), Role.STUDENT),
                0, 20, null, null
        );
        assertThat(page.messages()).hasSize(1);
        assertThat(page.messages().get(0).senderName()).isEqualTo("Former member");
        assertThat(page.messages().get(0).content()).isEqualTo("Hello classmates!");

        // Rejoin, then leave with keepPlansAndProgress = false -> deletes plan
        courseService.enrollCourse(member.getId(), created.id());
        lifecycleService.leaveCourse(created.id(), member.getId(), false);
        assertThat(studyPlanRepository.findByStudentIdAndCourseId(member.getId(), created.id())).isEmpty();
    }

    @Test
    void deleteCourse_blockedWhenOtherMembersExist_andSoftDeletesWhenSoleMember() {
        CourseDto created = courseService.createCourse(college.getId(), "OS 201", CourseType.THEORY, owner.getId());
        courseService.enrollCourse(member.getId(), created.id());

        assertThatThrownBy(() -> lifecycleService.deleteCourse(created.id(), owner.getId(), false))
                .isInstanceOf(ConflictException.class)
                .hasMessageContaining("other member");

        // Member leaves -> owner is now sole member -> soft-delete succeeds
        lifecycleService.leaveCourse(created.id(), member.getId(), true);
        lifecycleService.deleteCourse(created.id(), owner.getId(), false);

        Course deleted = courseRepository.findById(created.id()).orElseThrow();
        assertThat(deleted.getDeletedAt()).isNotNull();
        assertThat(deleted.getPurgeAfter()).isAfter(LocalDateTime.now().plusDays(20));

        List<CourseLifecycleLog> logs = lifecycleLogRepository.findByCourseIdOrderByCreatedAtDesc(created.id());
        assertThat(logs).extracting(CourseLifecycleLog::getAction)
                .contains(CourseLifecycleAction.SOFT_DELETE, CourseLifecycleAction.LEAVE);
    }

    @Test
    void archiveCourse_ownerOrAdminOnly_hidesFromJoinAndMakesChatReadOnly() {
        CourseDto created = courseService.createCourse(college.getId(), "Databases", CourseType.THEORY, owner.getId());
        courseService.enrollCourse(member.getId(), created.id());

        // Non-owner member cannot archive
        assertThatThrownBy(() -> lifecycleService.archiveCourse(created.id(), member.getId(), false))
                .isInstanceOf(ForbiddenException.class);

        // Owner archives
        lifecycleService.archiveCourse(created.id(), owner.getId(), false);
        courseService.clearCoursesCache();

        // Hidden from Join/Browse list
        assertThat(courseService.getAllCourses())
                .noneMatch(c -> c.id().equals(created.id()));

        // Chat becomes read-only
        assertThatThrownBy(() -> chatService.sendMessage(
                created.id(),
                new AuthenticatedUser(member.getId(), member.getEmail(), Role.STUDENT),
                new SendChatMessageRequest("Can I post?", ChatMessageType.GENERAL, null, null)
        )).isInstanceOf(ConflictException.class);
    }

    @Test
    void anonymizeUserMessages_removesContentAndMarksFormerMember() {
        CourseDto created = courseService.createCourse(college.getId(), "Networks", CourseType.THEORY, owner.getId());
        courseService.enrollCourse(member.getId(), created.id());

        chatService.sendMessage(
                created.id(),
                new AuthenticatedUser(member.getId(), member.getEmail(), Role.STUDENT),
                new SendChatMessageRequest("Secret personal message", ChatMessageType.GENERAL, null, null)
        );

        int count = lifecycleService.anonymizeUserMessages(member.getId());
        assertThat(count).isEqualTo(1);

        ChatPageDto page = chatService.getMessages(
                created.id(),
                new AuthenticatedUser(owner.getId(), owner.getEmail(), Role.STUDENT),
                0, 20, null, null
        );
        assertThat(page.messages()).hasSize(1);
        assertThat(page.messages().get(0).senderName()).isEqualTo("Former member");
        assertThat(page.messages().get(0).content()).isEqualTo("[Message removed]");
    }
}
