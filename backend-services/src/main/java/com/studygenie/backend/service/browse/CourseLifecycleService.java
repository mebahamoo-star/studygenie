package com.studygenie.backend.service.browse;

import com.studygenie.backend.dto.browse.*;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.CourseChatStatus;
import com.studygenie.backend.entity.enums.CourseLifecycleAction;
import com.studygenie.backend.entity.enums.CourseMemberRole;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.exception.ConflictException;
import com.studygenie.backend.exception.ForbiddenException;
import com.studygenie.backend.exception.ResourceNotFoundException;
import com.studygenie.backend.repository.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class CourseLifecycleService {

    private final CourseRepository courseRepository;
    private final CourseMemberRepository courseMemberRepository;
    private final CourseChatRepository courseChatRepository;
    private final ChatMessageRepository chatMessageRepository;
    private final CourseLifecycleLogRepository lifecycleLogRepository;
    private final StudentRepository studentRepository;
    private final StudyPlanRepository studyPlanRepository;
    private final PlanTaskRepository planTaskRepository;
    private final StudentTopicCompletionRepository topicCompletionRepository;

    @Value("${course.lifecycle.soft-delete-retention-days:30}")
    private int softDeleteRetentionDays;

    @Value("${course.lifecycle.empty-course-retention-days:30}")
    private int emptyCourseRetentionDays;

    public int getSoftDeleteRetentionDays() {
        return Math.max(1, softDeleteRetentionDays);
    }

    public int getEmptyCourseRetentionDays() {
        return Math.max(1, emptyCourseRetentionDays);
    }

    public List<CourseDto> toCourseDtos(List<Course> courses) {
        if (courses == null || courses.isEmpty()) {
            return List.of();
        }
        List<Long> courseIds = courses.stream()
                .map(Course::getId)
                .filter(java.util.Objects::nonNull)
                .distinct()
                .toList();
        java.util.Map<Long, Long> memberCounts = new java.util.HashMap<>();
        java.util.Map<Long, Long> enrolledCounts = new java.util.HashMap<>();
        if (!courseIds.isEmpty()) {
            for (Object[] row : courseMemberRepository.countActiveByCourseIds(courseIds)) {
                if (row != null && row.length >= 2 && row[0] != null && row[1] != null) {
                    memberCounts.put(((Number) row[0]).longValue(), ((Number) row[1]).longValue());
                }
            }
            for (Object[] row : studentRepository.countEnrolledByCourseIds(courseIds)) {
                if (row != null && row.length >= 2 && row[0] != null && row[1] != null) {
                    enrolledCounts.put(((Number) row[0]).longValue(), ((Number) row[1]).longValue());
                }
            }
        }
        return courses.stream()
                .map(course -> {
                    long activeCount = Math.max(
                            memberCounts.getOrDefault(course.getId(), 0L),
                            enrolledCounts.getOrDefault(course.getId(), 0L)
                    );
                    return new CourseDto(
                            course.getId(),
                            course.getName(),
                            course.getCollege() != null ? course.getCollege().getId() : null,
                            course.getStatus(),
                            course.getEffectiveCourseType(),
                            course.getOwnerId(),
                            course.getArchivedAt(),
                            course.getDeletedAt(),
                            activeCount,
                            course.isReadOnly()
                    );
                })
                .toList();
    }

    public CourseDto toCourseDto(Course course) {
        long activeCount = Math.max(
                courseMemberRepository.countByCourseIdAndLeftAtIsNull(course.getId()),
                studentRepository.countEnrolledStudentsByCourseId(course.getId())
        );
        return new CourseDto(
                course.getId(),
                course.getName(),
                course.getCollege() != null ? course.getCollege().getId() : null,
                course.getStatus(),
                course.getEffectiveCourseType(),
                course.getOwnerId(),
                course.getArchivedAt(),
                course.getDeletedAt(),
                activeCount,
                course.isReadOnly()
        );
    }

    public void requireWritable(Course course) {
        if (course.isDeleted()) {
            throw new ConflictException("This course has been deleted.", "COURSE_DELETED");
        }
        if (course.isArchived()) {
            throw new ConflictException("This course is archived and read-only.", "COURSE_ARCHIVED");
        }
        if (course.isLocked()) {
            throw new ConflictException("This course is locked and read-only.", "COURSE_LOCKED");
        }
    }

    @Transactional
    public void onCourseCreated(Course course, Long creatorId) {
        if (creatorId != null && course.getOwnerId() == null) {
            course.setOwnerId(creatorId);
            courseRepository.save(course);
        }
        if (creatorId != null) {
            ensureActiveMember(course, creatorId);
        }
        ensureActiveChat(course.getId());
    }

    @Transactional
    public CourseMember ensureActiveMember(Course course, Long studentId) {
        CourseMemberRole targetRole = Objects.equals(course.getOwnerId(), studentId)
                ? CourseMemberRole.OWNER
                : CourseMemberRole.MEMBER;

        Optional<CourseMember> existingOpt = courseMemberRepository.findByCourseIdAndStudentId(course.getId(), studentId);
        CourseMember member;
        if (existingOpt.isPresent()) {
            member = existingOpt.get();
            member.setLeftAt(null);
            if (Objects.equals(course.getOwnerId(), studentId)) {
                member.setRole(CourseMemberRole.OWNER);
            }
        } else {
            member = CourseMember.builder()
                    .courseId(course.getId())
                    .studentId(studentId)
                    .role(targetRole)
                    .build();
        }
        if (course.getEmptySince() != null) {
            course.setEmptySince(null);
            courseRepository.save(course);
        }
        return courseMemberRepository.save(member);
    }

    @Transactional
    public CourseChat ensureActiveChat(Long courseId) {
        return courseChatRepository
                .findFirstByCourseIdAndStatusOrderByCreatedAtDesc(courseId, CourseChatStatus.ACTIVE)
                .orElseGet(() -> courseChatRepository.save(CourseChat.builder()
                        .courseId(courseId)
                        .semesterLabel("Current Semester")
                        .status(CourseChatStatus.ACTIVE)
                        .build()));
    }

    @Transactional
    public void leaveCourse(Long courseId, Long studentId, boolean keepPlansAndProgress) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));

        long otherActiveMembers = countOtherActiveMembers(courseId, studentId);
        if (Objects.equals(course.getOwnerId(), studentId) && otherActiveMembers > 0) {
            throw new ConflictException(
                    "As the course owner, transfer ownership to another member or archive the course before leaving.",
                    "OWNER_MUST_TRANSFER_OR_ARCHIVE"
            );
        }

        LocalDateTime now = LocalDateTime.now();
        courseMemberRepository.findByCourseIdAndStudentId(courseId, studentId).ifPresentOrElse(member -> {
            member.setLeftAt(now);
            courseMemberRepository.save(member);
        }, () -> courseMemberRepository.save(CourseMember.builder()
                .courseId(courseId)
                .studentId(studentId)
                .role(Objects.equals(course.getOwnerId(), studentId) ? CourseMemberRole.OWNER : CourseMemberRole.MEMBER)
                .leftAt(now)
                .build()));

        studentRepository.findById(studentId).ifPresent(student -> {
            if (student.getEnrolledCourses() != null && student.getEnrolledCourses().removeIf(c -> c.getId().equals(courseId))) {
                studentRepository.save(student);
            }
        });

        if (!keepPlansAndProgress) {
            studyPlanRepository.findByStudentIdAndCourseId(studentId, courseId).ifPresent(plan -> {
                List<PlanTask> tasks = planTaskRepository.findByStudyPlanId(plan.getId());
                if (!tasks.isEmpty()) {
                    planTaskRepository.deleteAll(tasks);
                }
                studyPlanRepository.delete(plan);
            });
            topicCompletionRepository.deleteByStudentIdAndCourseId(studentId, courseId);
        }

        if (countActiveMembers(courseId) == 0) {
            course.setEmptySince(now);
            courseRepository.save(course);
        }

        recordLog(courseId, studentId,
                Objects.equals(course.getOwnerId(), studentId) ? "OWNER" : "MEMBER",
                CourseLifecycleAction.LEAVE,
                "keepPlansAndProgress=" + keepPlansAndProgress);
    }

    @Transactional
    public CourseDto archiveCourse(Long courseId, Long actorId, boolean isAdmin) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        requireOwnerOrAdmin(course, actorId, isAdmin);

        if (!course.isArchived()) {
            LocalDateTime now = LocalDateTime.now();
            course.setArchivedAt(now);
            course.setArchivedBy(actorId);
            courseRepository.save(course);

            archiveActiveChats(courseId, now);
            recordLog(courseId, actorId, resolveActorRole(course, actorId, isAdmin),
                    CourseLifecycleAction.ARCHIVE, "Course and active chat archived (read-only)");
        }
        return toCourseDto(course);
    }

    @Transactional
    public CourseDto unarchiveCourse(Long courseId, Long actorId, boolean isAdmin) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        requireOwnerOrAdmin(course, actorId, isAdmin);

        if (course.isDeleted()) {
            throw new ConflictException("Restore the deleted course before unarchiving it.", "COURSE_DELETED");
        }

        course.setArchivedAt(null);
        course.setArchivedBy(null);
        courseRepository.save(course);
        ensureActiveChat(courseId);

        recordLog(courseId, actorId, resolveActorRole(course, actorId, isAdmin),
                CourseLifecycleAction.UNARCHIVE, "Course unarchived");
        return toCourseDto(course);
    }

    @Transactional
    public CourseDto transferOwnership(Long courseId, Long actorId, boolean isAdmin, Long newOwnerId) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        requireOwnerOrAdmin(course, actorId, isAdmin);

        if (Objects.equals(course.getOwnerId(), newOwnerId)) {
            throw new BadRequestException("Selected student is already the course owner.");
        }

        boolean isNewOwnerActiveMember = courseMemberRepository.findByCourseIdAndStudentId(courseId, newOwnerId)
                .map(CourseMember::isActive)
                .orElse(false)
                || studentRepository.countEnrollmentByCourseIdAndStudentId(courseId, newOwnerId) > 0;
        if (!isNewOwnerActiveMember) {
            throw new BadRequestException("New owner must be an active member of this course.");
        }

        Long previousOwnerId = course.getOwnerId();
        if (previousOwnerId != null) {
            courseMemberRepository.findByCourseIdAndStudentId(courseId, previousOwnerId).ifPresent(prev -> {
                prev.setRole(CourseMemberRole.MEMBER);
                courseMemberRepository.save(prev);
            });
        }

        CourseMember nextOwnerMember = courseMemberRepository.findByCourseIdAndStudentId(courseId, newOwnerId)
                .orElseGet(() -> CourseMember.builder()
                        .courseId(courseId)
                        .studentId(newOwnerId)
                        .role(CourseMemberRole.OWNER)
                        .build());
        nextOwnerMember.setRole(CourseMemberRole.OWNER);
        nextOwnerMember.setLeftAt(null);
        courseMemberRepository.save(nextOwnerMember);

        course.setOwnerId(newOwnerId);
        courseRepository.save(course);

        recordLog(courseId, actorId, resolveActorRole(course, actorId, isAdmin),
                CourseLifecycleAction.TRANSFER_OWNERSHIP,
                "previousOwnerId=" + previousOwnerId + ", newOwnerId=" + newOwnerId);
        return toCourseDto(course);
    }

    @Transactional
    public void deleteCourse(Long courseId, Long actorId, boolean isAdmin) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        requireOwnerOrAdmin(course, actorId, isAdmin);

        long otherMembers = countOtherActiveMembers(courseId, actorId);
        if (otherMembers > 0) {
            throw new ConflictException(
                    "Cannot delete this shared course while " + otherMembers
                            + " other member(s) are still enrolled. Transfer ownership or archive the course instead.",
                    "COURSE_HAS_OTHER_MEMBERS"
            );
        }

        LocalDateTime now = LocalDateTime.now();
        course.setDeletedAt(now);
        course.setPurgeAfter(now.plusDays(getSoftDeleteRetentionDays()));
        courseRepository.save(course);
        archiveActiveChats(courseId, now);

        recordLog(courseId, actorId, resolveActorRole(course, actorId, isAdmin),
                CourseLifecycleAction.SOFT_DELETE,
                "Soft-deleted; scheduled hard delete after " + getSoftDeleteRetentionDays() + " days");
    }

    @Transactional
    public CourseDto restoreCourse(Long courseId, Long actorId, boolean isAdmin) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        requireOwnerOrAdmin(course, actorId, isAdmin);

        course.setDeletedAt(null);
        course.setPurgeAfter(null);
        courseRepository.save(course);

        recordLog(courseId, actorId, resolveActorRole(course, actorId, isAdmin),
                CourseLifecycleAction.RESTORE, "Course restored from soft delete");
        return toCourseDto(course);
    }

    @Transactional
    public CourseChatDto startNewSemester(Long courseId, Long actorId, boolean isAdmin, String semesterLabel) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        requireOwnerOrAdmin(course, actorId, isAdmin);
        if (course.isDeleted()) {
            throw new ConflictException("Restore the deleted course before starting a new semester.", "COURSE_DELETED");
        }

        LocalDateTime now = LocalDateTime.now();
        archiveActiveChats(courseId, now);

        if (course.isArchived()) {
            course.setArchivedAt(null);
            course.setArchivedBy(null);
            courseRepository.save(course);
        }

        String label = (semesterLabel != null && !semesterLabel.isBlank())
                ? semesterLabel.trim()
                : "New Semester (" + now.toLocalDate() + ")";
        CourseChat nextChat = courseChatRepository.save(CourseChat.builder()
                .courseId(courseId)
                .semesterLabel(label)
                .status(CourseChatStatus.ACTIVE)
                .build());

        recordLog(courseId, actorId, resolveActorRole(course, actorId, isAdmin),
                CourseLifecycleAction.START_NEW_SEMESTER,
                "Archived previous chat and created chat " + nextChat.getId() + " (" + label + ")");
        return toChatDto(nextChat);
    }

    @Transactional(readOnly = true)
    public List<CourseMemberDto> getActiveMembers(Long courseId) {
        courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        List<CourseMember> members = courseMemberRepository.findByCourseIdAndLeftAtIsNull(courseId);
        Set<Long> seenIds = new HashSet<>();
        List<CourseMemberDto> result = new ArrayList<>();

        Map<Long, Student> studentsById = studentRepository.findAllById(
                members.stream().map(CourseMember::getStudentId).collect(Collectors.toSet())
        ).stream().collect(Collectors.toMap(Student::getId, s -> s));

        for (CourseMember m : members) {
            seenIds.add(m.getStudentId());
            Student s = studentsById.get(m.getStudentId());
            result.add(new CourseMemberDto(
                    m.getStudentId(),
                    s != null ? s.getFullName() : "Student",
                    s != null ? s.getAvatarUrl() : null,
                    m.getRole(),
                    m.getJoinedAt()
            ));
        }

        // Include any legacy enrolled student not yet in course_members
        for (Long sid : studentRepository.findStudentIdsEnrolledInCourse(courseId)) {
            if (seenIds.add(sid)) {
                Student s = studentRepository.findById(sid).orElse(null);
                result.add(new CourseMemberDto(
                        sid,
                        s != null ? s.getFullName() : "Student",
                        s != null ? s.getAvatarUrl() : null,
                        CourseMemberRole.MEMBER,
                        null
                ));
            }
        }
        return result;
    }

    @Transactional(readOnly = true)
    public List<CourseLifecycleLogDto> getLifecycleLogs(Long courseId, Long actorId, boolean isAdmin) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        requireOwnerOrAdmin(course, actorId, isAdmin);
        return lifecycleLogRepository.findByCourseIdOrderByCreatedAtDesc(courseId).stream()
                .map(l -> new CourseLifecycleLogDto(
                        l.getId(), l.getCourseId(), l.getActorId(), l.getActorRole(),
                        l.getAction(), l.getDetails(), l.getCreatedAt()))
                .toList();
    }

    @Transactional
    public List<CourseChatDto> getChats(Long courseId) {
        courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        List<CourseChat> chats = courseChatRepository.findByCourseIdOrderByCreatedAtDesc(courseId);
        if (chats.isEmpty()) {
            CourseChat created = ensureActiveChat(courseId);
            return List.of(toChatDto(created));
        }
        return chats.stream().map(this::toChatDto).toList();
    }

    @Transactional
    public int anonymizeUserMessages(Long studentId) {
        List<ChatMessage> messages = chatMessageRepository.findBySenderId(studentId);
        if (messages.isEmpty()) {
            return 0;
        }
        Set<Long> touchedCourseIds = new HashSet<>();
        for (ChatMessage msg : messages) {
            msg.setAnonymized(true);
            msg.setContent("[Message removed]");
            if (msg.getCourse() != null) {
                touchedCourseIds.add(msg.getCourse().getId());
            }
        }
        chatMessageRepository.saveAll(messages);
        for (Long cid : touchedCourseIds) {
            recordLog(cid, studentId, "MEMBER", CourseLifecycleAction.ANONYMIZE_USER_MESSAGES,
                    "Anonymized user messages due to data deletion request");
        }
        return messages.size();
    }

    private void archiveActiveChats(Long courseId, LocalDateTime now) {
        List<CourseChat> chats = courseChatRepository.findByCourseIdOrderByCreatedAtDesc(courseId);
        for (CourseChat chat : chats) {
            if (!chat.isArchived()) {
                chat.setStatus(CourseChatStatus.ARCHIVED);
                chat.setArchivedAt(now);
                courseChatRepository.save(chat);
            }
        }
    }

    private long countActiveMembers(Long courseId) {
        long memberTableCount = courseMemberRepository.countByCourseIdAndLeftAtIsNull(courseId);
        long legacyCount = studentRepository.countEnrolledStudentsByCourseId(courseId);
        return Math.max(memberTableCount, legacyCount);
    }

    private long countOtherActiveMembers(Long courseId, Long actorId) {
        Set<Long> otherIds = new HashSet<>();
        for (CourseMember m : courseMemberRepository.findByCourseIdAndLeftAtIsNull(courseId)) {
            if (!Objects.equals(m.getStudentId(), actorId)) {
                otherIds.add(m.getStudentId());
            }
        }
        for (Long sid : studentRepository.findStudentIdsEnrolledInCourse(courseId)) {
            if (!Objects.equals(sid, actorId)) {
                otherIds.add(sid);
            }
        }
        return otherIds.size();
    }

    private void requireOwnerOrAdmin(Course course, Long actorId, boolean isAdmin) {
        if (isAdmin) {
            return;
        }
        if (actorId == null || !Objects.equals(course.getOwnerId(), actorId)) {
            throw new ForbiddenException("Only the course owner or an admin can perform this action.");
        }
    }

    private String resolveActorRole(Course course, Long actorId, boolean isAdmin) {
        if (isAdmin && !Objects.equals(course.getOwnerId(), actorId)) {
            return "ADMIN";
        }
        return Objects.equals(course.getOwnerId(), actorId) ? "OWNER" : "MEMBER";
    }

    public void recordFileDeletionLog(Long courseId, Long actorId, boolean isAdmin, String fileName) {
        Course course = courseRepository.findById(courseId).orElse(null);
        String role = course != null ? resolveActorRole(course, actorId, isAdmin) : (isAdmin ? "ADMIN" : "OWNER");
        recordLog(courseId, actorId, role, CourseLifecycleAction.DELETE_SYLLABUS_FILE,
                "Deleted syllabus file '" + fileName + "'");
    }

    private void recordLog(Long courseId, Long actorId, String actorRole, CourseLifecycleAction action, String details) {
        lifecycleLogRepository.save(CourseLifecycleLog.builder()
                .courseId(courseId)
                .actorId(actorId)
                .actorRole(actorRole)
                .action(action)
                .details(details)
                .build());
    }

    private CourseChatDto toChatDto(CourseChat chat) {
        return new CourseChatDto(
                chat.getId(),
                chat.getCourseId(),
                chat.getSemesterLabel(),
                chat.getStatus(),
                chat.getCreatedAt(),
                chat.getArchivedAt()
        );
    }
}
