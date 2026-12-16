package com.studygenie.backend.service.notification;

import com.studygenie.backend.dto.notification.NotificationDto;
import com.studygenie.backend.dto.notification.NotificationEventDto;
import com.studygenie.backend.dto.notification.NotificationListDto;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.ChatMessageType;
import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.entity.enums.NotificationType;
import com.studygenie.backend.exception.ResourceNotFoundException;
import com.studygenie.backend.repository.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.PageRequest;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class NotificationService {

    private static final int MAX_PREVIEW_LEN = 120;
    private static final long ACTIVE_CHAT_TTL_MS = 5 * 60 * 1000L;

    private record ActiveChatView(Long courseId, String channel, long updatedAtMs) {}

    private final NotificationRepository notificationRepository;
    private final StudentRepository studentRepository;
    private final CourseMemberRepository courseMemberRepository;
    private final ChatMuteRepository chatMuteRepository;
    private final ChatMessageRepository chatMessageRepository;
    private final ExamRepository examRepository;
    private final SyllabusRepository syllabusRepository;
    private final CollegeRepository collegeRepository;
    private final SimpMessagingTemplate messagingTemplate;

    private final Map<Long, ActiveChatView> activeChatViews = new ConcurrentHashMap<>();

    @Transactional(readOnly = true)
    public NotificationListDto getNotifications(Long userId) {
        List<Notification> list = notificationRepository.findByRecipientIdOrderByUpdatedAtDesc(
                userId,
                PageRequest.of(0, 50)
        );
        long unreadCount = notificationRepository.countByRecipientIdAndReadFalse(userId);
        List<NotificationDto> dtos = toDtosWithAvailability(list);
        return new NotificationListDto(dtos, unreadCount);
    }

    @Transactional
    public NotificationListDto markAsRead(Long userId, Long notificationId) {
        Notification notification = notificationRepository.findByIdAndRecipientId(notificationId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Notification not found"));
        if (!notification.isRead()) {
            notification.setRead(true);
            notificationRepository.save(notification);
        }
        long unreadCount = notificationRepository.countByRecipientIdAndReadFalse(userId);
        NotificationDto dto = toDtosWithAvailability(List.of(notification)).get(0);
        return new NotificationListDto(List.of(dto), unreadCount);
    }

    @Transactional
    public long markAllAsRead(Long userId) {
        notificationRepository.markAllAsReadByRecipientId(userId);
        return 0L;
    }

    @Transactional
    public long setActiveChatView(Long userId, Long courseId, String channel) {
        if (courseId == null) {
            activeChatViews.remove(userId);
        } else {
            String normalizedChannel = normalizeChannel(channel);
            activeChatViews.put(userId, new ActiveChatView(courseId, normalizedChannel, System.currentTimeMillis()));
            notificationRepository.markChatChannelAsRead(userId, NotificationType.CHAT_MESSAGE, courseId, normalizedChannel);
        }
        return notificationRepository.countByRecipientIdAndReadFalse(userId);
    }

    public void clearActiveChatView(Long userId) {
        if (userId != null) {
            activeChatViews.remove(userId);
        }
    }

    @Transactional
    public void notifyChatMessage(Course course, ChatMessage message, Student sender) {
        if (course == null || message == null || sender == null || course.getId() == null || sender.getId() == null) {
            return;
        }
        Long courseId = course.getId();
        String channel = message.getType() == ChatMessageType.QUESTION ? "QUESTION" : "GENERAL";
        String senderName = resolveDisplayName(sender);
        String preview = truncatePreview(message.getContent());

        Set<Long> uniqueRecipients = new LinkedHashSet<>();
        if (course.getOwnerId() != null) {
            uniqueRecipients.add(course.getOwnerId());
        }
        Set<Long> leftMemberIds = new HashSet<>();
        for (CourseMember member : courseMemberRepository.findByCourseId(courseId)) {
            if (member.getStudentId() != null) {
                if (member.isActive()) {
                    uniqueRecipients.add(member.getStudentId());
                } else {
                    leftMemberIds.add(member.getStudentId());
                }
            }
        }
        List<Long> enrolledIds = studentRepository.findStudentIdsEnrolledInCourse(courseId);
        if (enrolledIds != null) {
            for (Long id : enrolledIds) {
                if (id != null && !leftMemberIds.contains(id)) {
                    uniqueRecipients.add(id);
                }
            }
        }
        if (uniqueRecipients.isEmpty()) {
            return;
        }

        LocalDateTime now = LocalDateTime.now();
        Set<Long> mutedIds = chatMuteRepository.findAllByCourseIdWithUsers(courseId).stream()
                .filter(m -> m.isActive(now))
                .map(m -> m.getStudent().getId())
                .collect(Collectors.toSet());

        for (Long recipientId : uniqueRecipients) {
            if (recipientId == null || recipientId.equals(sender.getId())) {
                continue;
            }
            if (mutedIds.contains(recipientId)) {
                continue;
            }
            if (isActivelyViewingChat(recipientId, courseId, channel)) {
                continue;
            }

            Notification existing = notificationRepository
                    .findFirstByRecipientIdAndTypeAndCourseIdAndChannelAndReadFalseOrderByUpdatedAtDesc(
                            recipientId,
                            NotificationType.CHAT_MESSAGE,
                            courseId,
                            channel
                    )
                    .orElse(null);

            Notification saved;
            if (existing != null) {
                existing.setUnreadCount(existing.getUnreadCount() + 1);
                existing.setSourceId(message.getId());
                existing.setParentSourceId(message.getParentId());
                existing.setSenderId(sender.getId());
                existing.setSenderName(senderName);
                existing.setPreview(preview);
                existing.setCourseName(course.getName());
                existing.setUpdatedAt(LocalDateTime.now());
                saved = notificationRepository.save(existing);
            } else {
                saved = notificationRepository.save(Notification.builder()
                        .recipientId(recipientId)
                        .type(NotificationType.CHAT_MESSAGE)
                        .courseId(courseId)
                        .courseName(course.getName())
                        .channel(channel)
                        .sourceId(message.getId())
                        .parentSourceId(message.getParentId())
                        .senderId(sender.getId())
                        .senderName(senderName)
                        .preview(preview)
                        .unreadCount(1)
                        .read(false)
                        .build());
            }

            pushRealtime(recipientId, toDto(saved, true));
        }
    }

    @Transactional
    public void notifyExamAdded(Exam exam, Course course, Student creator) {
        if (exam == null || course == null || creator == null || course.getId() == null || creator.getId() == null) {
            return;
        }
        if (course.isDeleted() || course.getStatus() != CourseStatus.READY || course.getCollege() == null || course.getCollege().getUniversity() == null) {
            return;
        }
        Long courseCollegeId = course.getCollege().getId();
        Long uniId = course.getCollege().getUniversity().getId();
        if (uniId == null || courseCollegeId == null) {
            return;
        }

        Long courseId = course.getId();
        Long syllabusUploaderId = syllabusRepository.findByCourseIdWithUploader(courseId)
                .map(Syllabus::getUploadedBy)
                .map(Student::getId)
                .orElse(null);

        Set<Long> enrolledIds = new HashSet<>(studentRepository.findStudentIdsEnrolledInCourse(courseId));
        List<Student> uniStudents = studentRepository.findByUniversityId(uniId);
        Map<String, Long> collegeIdByName = new HashMap<>();
        for (College c : collegeRepository.findByUniversityId(uniId)) {
            if (c.getName() != null && !c.getName().isBlank()) {
                collegeIdByName.put(c.getName().trim().toLowerCase(Locale.ROOT), c.getId());
            }
        }

        String senderName = (exam.getUploaderName() != null && !exam.getUploaderName().isBlank())
                ? exam.getUploaderName()
                : resolveDisplayName(creator);
        String preview = (exam.getType() != null && !exam.getType().isBlank() ? exam.getType().trim() : "Exam")
                + (exam.getDate() != null ? " · " + exam.getDate() : "");

        for (Student candidate : uniStudents) {
            Long recipientId = candidate.getId();
            if (recipientId == null || recipientId.equals(creator.getId())) {
                continue;
            }
            if (Objects.equals(course.getOwnerId(), recipientId) || Objects.equals(syllabusUploaderId, recipientId)) {
                continue;
            }
            if (enrolledIds.contains(recipientId)) {
                continue;
            }
            Long candidateCollegeId = candidate.getEffectiveCollegeId();
            if (candidateCollegeId == null && candidate.getCollege() != null && !candidate.getCollege().isBlank()) {
                candidateCollegeId = collegeIdByName.get(candidate.getCollege().trim().toLowerCase(Locale.ROOT));
            }
            if (!Objects.equals(courseCollegeId, candidateCollegeId)) {
                continue;
            }

            Notification saved = notificationRepository.save(Notification.builder()
                    .recipientId(recipientId)
                    .type(NotificationType.EXAM_ADDED)
                    .courseId(courseId)
                    .courseName(course.getName())
                    .channel("EXAM")
                    .sourceId(exam.getId())
                    .senderId(creator.getId())
                    .senderName(senderName)
                    .preview(truncatePreview(preview))
                    .unreadCount(1)
                    .read(false)
                    .build());

            pushRealtime(recipientId, toDto(saved, true));
        }
    }

    private void pushRealtime(Long recipientId, NotificationDto dto) {
        long unreadCount = notificationRepository.countByRecipientIdAndReadFalse(recipientId);
        NotificationEventDto event = new NotificationEventDto("NOTIFICATION_UPSERT", dto, unreadCount);
        Runnable send = () -> {
            try {
                messagingTemplate.convertAndSend("/topic/users/" + recipientId + "/notifications", event);
            } catch (Exception e) {
                log.warn("Failed to broadcast notification to user {}: {}", recipientId, e.getMessage());
            }
        };
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    send.run();
                }
            });
        } else {
            send.run();
        }
    }

    private boolean isActivelyViewingChat(Long userId, Long courseId, String channel) {
        ActiveChatView view = activeChatViews.get(userId);
        if (view == null) {
            return false;
        }
        if (System.currentTimeMillis() - view.updatedAtMs() > ACTIVE_CHAT_TTL_MS) {
            activeChatViews.remove(userId);
            return false;
        }
        return Objects.equals(view.courseId(), courseId) && Objects.equals(view.channel(), channel);
    }

    private List<NotificationDto> toDtosWithAvailability(List<Notification> list) {
        if (list.isEmpty()) {
            return List.of();
        }
        Set<Long> chatIds = list.stream()
                .filter(n -> n.getType() == NotificationType.CHAT_MESSAGE && n.getSourceId() != null)
                .map(Notification::getSourceId)
                .collect(Collectors.toSet());
        Set<Long> examIds = list.stream()
                .filter(n -> n.getType() == NotificationType.EXAM_ADDED && n.getSourceId() != null)
                .map(Notification::getSourceId)
                .collect(Collectors.toSet());

        Set<Long> availableChatIds = chatIds.isEmpty()
                ? Set.of()
                : chatMessageRepository.findAllById(chatIds).stream()
                        .filter(m -> !m.isDeleted())
                        .map(ChatMessage::getId)
                        .collect(Collectors.toSet());

        Set<Long> availableExamIds = examIds.isEmpty()
                ? Set.of()
                : examRepository.findAllById(examIds).stream()
                        .map(Exam::getId)
                        .collect(Collectors.toSet());

        return list.stream()
                .map(n -> {
                    boolean available = n.getSourceId() != null && switch (n.getType()) {
                        case CHAT_MESSAGE -> availableChatIds.contains(n.getSourceId());
                        case EXAM_ADDED -> availableExamIds.contains(n.getSourceId());
                    };
                    return toDto(n, available);
                })
                .toList();
    }

    private NotificationDto toDto(Notification n, boolean available) {
        return new NotificationDto(
                n.getId(),
                n.getType(),
                n.getCourseId(),
                n.getCourseName(),
                n.getChannel(),
                n.getSourceId(),
                n.getParentSourceId(),
                n.getSenderId(),
                n.getSenderName(),
                n.getPreview(),
                n.getUnreadCount(),
                n.isRead(),
                available,
                n.getCreatedAt(),
                n.getUpdatedAt()
        );
    }

    private String normalizeChannel(String channel) {
        if ("QUESTION".equalsIgnoreCase(channel) || "QA".equalsIgnoreCase(channel)) {
            return "QUESTION";
        }
        return "GENERAL";
    }

    private String resolveDisplayName(Student s) {
        if (s.getFullName() != null && !s.getFullName().isBlank()) {
            return s.getFullName().trim();
        }
        return s.getEmail() != null ? s.getEmail() : "Classmate";
    }

    private String truncatePreview(String content) {
        if (content == null) {
            return "";
        }
        String clean = content.trim().replaceAll("\\s+", " ");
        if (clean.length() <= MAX_PREVIEW_LEN) {
            return clean;
        }
        return clean.substring(0, MAX_PREVIEW_LEN - 1) + "…";
    }
}
