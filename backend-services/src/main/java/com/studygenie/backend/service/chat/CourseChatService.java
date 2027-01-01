package com.studygenie.backend.service.chat;

import com.studygenie.backend.dto.chat.*;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.ChatMessageType;
import com.studygenie.backend.entity.enums.Role;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.exception.ForbiddenException;
import com.studygenie.backend.exception.ResourceNotFoundException;
import com.studygenie.backend.exception.TooManyRequestsException;
import com.studygenie.backend.repository.*;
import com.studygenie.backend.security.AuthenticatedUser;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

@Service
public class CourseChatService {

    private static final Logger log = LoggerFactory.getLogger(CourseChatService.class);
    private static final long RATE_WINDOW_MS = 60_000L;

    private final ChatMessageRepository chatMessageRepository;
    private final ChatMuteRepository chatMuteRepository;
    private final ChatReportRepository chatReportRepository;
    private final ChatReadStateRepository chatReadStateRepository;
    private final GenieFeedbackRepository genieFeedbackRepository;
    private final GenieWrongAnswerReportRepository genieWrongAnswerReportRepository;
    private final CourseRepository courseRepository;
    private final StudentRepository studentRepository;
    private final SyllabusRepository syllabusRepository;
    private final TopicRepository topicRepository;
    private final SimpMessagingTemplate messagingTemplate;
    private final GenieChatService genieChatService;

    private final int maxMessageLength;
    private final int rateLimitPerMinute;
    private final int retentionDays;

    @Autowired(required = false)
    private CourseMemberRepository courseMemberRepository;

    @Autowired(required = false)
    private com.studygenie.backend.service.notification.NotificationService notificationService;

    private final Map<Long, RateWindow> rateCounters = new ConcurrentHashMap<>();

    public CourseChatService(
            ChatMessageRepository chatMessageRepository,
            ChatMuteRepository chatMuteRepository,
            ChatReportRepository chatReportRepository,
            ChatReadStateRepository chatReadStateRepository,
            GenieFeedbackRepository genieFeedbackRepository,
            GenieWrongAnswerReportRepository genieWrongAnswerReportRepository,
            CourseRepository courseRepository,
            StudentRepository studentRepository,
            SyllabusRepository syllabusRepository,
            TopicRepository topicRepository,
            SimpMessagingTemplate messagingTemplate,
            GenieChatService genieChatService,
            @Value("${app.chat.max-message-length:2000}") int maxMessageLength,
            @Value("${app.chat.rate-limit-per-minute:20}") int rateLimitPerMinute,
            @Value("${app.chat.retention-days:90}") int retentionDays) {
        this.chatMessageRepository = chatMessageRepository;
        this.chatMuteRepository = chatMuteRepository;
        this.chatReportRepository = chatReportRepository;
        this.chatReadStateRepository = chatReadStateRepository;
        this.genieFeedbackRepository = genieFeedbackRepository;
        this.genieWrongAnswerReportRepository = genieWrongAnswerReportRepository;
        this.courseRepository = courseRepository;
        this.studentRepository = studentRepository;
        this.syllabusRepository = syllabusRepository;
        this.topicRepository = topicRepository;
        this.messagingTemplate = messagingTemplate;
        this.genieChatService = genieChatService;
        this.maxMessageLength = maxMessageLength;
        this.rateLimitPerMinute = rateLimitPerMinute;
        this.retentionDays = retentionDays;
    }

    @Transactional(readOnly = true)
    public ChatPageDto getMessages(
            Long courseId,
            AuthenticatedUser user,
            int page,
            int size,
            ChatMessageType type,
            Long topicId) {
        requireMember(courseId, user.id());
        int safePage = Math.max(0, page);
        int safeSize = Math.min(Math.max(1, size), 100);

        Page<ChatMessage> result = chatMessageRepository.findTopLevelMessages(
                courseId, type, topicId, PageRequest.of(safePage, safeSize));

        Long ownerId = resolveCourseOwnerId(courseId);
        Map<Long, Long> replyCounts = loadReplyCounts(result.getContent());
        FeedbackStats feedbackStats = loadFeedbackStats(result.getContent(), user.id());

        List<ChatMessageDto> dtos = result.getContent().stream()
                .map(m -> toDto(m, ownerId, replyCounts.getOrDefault(m.getId(), 0L), feedbackStats))
                .toList();

        ChatMute activeMute = getActiveMute(courseId, user.id());
        GenieQuotaDto quota = genieChatService.getQuota(user.id());
        return new ChatPageDto(
                dtos,
                result.getNumber(),
                result.getSize(),
                result.getTotalElements(),
                result.getTotalPages(),
                result.hasNext(),
                canModerate(courseId, user, ownerId),
                activeMute != null,
                activeMute != null ? activeMute.getMutedUntil() : null,
                quota.dailyLimit(),
                quota.remainingToday()
        );
    }

    @Transactional(readOnly = true)
    public List<ChatMessageDto> getMissedMessages(Long courseId, AuthenticatedUser user, Long afterId) {
        requireMember(courseId, user.id());
        long safeAfterId = afterId != null ? afterId : 0L;
        Long ownerId = resolveCourseOwnerId(courseId);
        List<ChatMessage> missed = chatMessageRepository.findMissedMessages(courseId, safeAfterId);
        Map<Long, Long> replyCounts = loadReplyCounts(missed);
        FeedbackStats feedbackStats = loadFeedbackStats(missed, user.id());
        return missed.stream()
                .map(m -> toDto(m, ownerId, replyCounts.getOrDefault(m.getId(), 0L), feedbackStats))
                .toList();
    }

    @Transactional(readOnly = true)
    public ChatThreadDto getThread(Long courseId, AuthenticatedUser user, Long parentId) {
        requireMember(courseId, user.id());
        ChatMessage question = chatMessageRepository.findByIdAndCourseId(parentId, courseId)
                .filter(m -> !m.isDeleted())
                .orElseThrow(() -> new ResourceNotFoundException("Message not found"));
        Long ownerId = resolveCourseOwnerId(courseId);
        List<ChatMessage> replies = chatMessageRepository.findRepliesByParentId(courseId, parentId);
        List<ChatMessage> allInThread = new ArrayList<>(replies.size() + 1);
        allInThread.add(question);
        allInThread.addAll(replies);
        FeedbackStats feedbackStats = loadFeedbackStats(allInThread, user.id());

        List<ChatMessageDto> replyDtos = replies.stream()
                .map(r -> toDto(r, ownerId, 0L, feedbackStats))
                .toList();
        return new ChatThreadDto(toDto(question, ownerId, replyDtos.size(), feedbackStats), replyDtos);
    }

    @Transactional(readOnly = true)
    public List<ChatMessageDto> getPinnedMessages(Long courseId, AuthenticatedUser user) {
        requireMember(courseId, user.id());
        Long ownerId = resolveCourseOwnerId(courseId);
        List<ChatMessage> pinned = chatMessageRepository.findPinnedMessages(courseId);
        Map<Long, Long> replyCounts = loadReplyCounts(pinned);
        FeedbackStats feedbackStats = loadFeedbackStats(pinned, user.id());
        return pinned.stream()
                .map(m -> toDto(m, ownerId, replyCounts.getOrDefault(m.getId(), 0L), feedbackStats))
                .toList();
    }

    @Transactional(readOnly = true)
    public List<TopHelperDto> getTopHelpers(Long courseId, AuthenticatedUser user) {
        requireMember(courseId, user.id());
        List<Object[]> rows = chatMessageRepository.findTopHelpers(courseId, PageRequest.of(0, 5));
        List<TopHelperDto> helpers = new ArrayList<>();
        for (Object[] row : rows) {
            Long studentId = (Long) row[0];
            String fullName = sanitizeDisplayName((String) row[1]);
            String avatarUrl = (String) row[2];
            long count = ((Number) row[3]).longValue();
            helpers.add(new TopHelperDto(studentId, fullName, avatarUrl, count));
        }
        return helpers;
    }

    @Transactional(readOnly = true)
    public GenieQuotaDto getGenieQuota(Long courseId, AuthenticatedUser user) {
        requireMember(courseId, user.id());
        return genieChatService.getQuota(user.id());
    }

    @Transactional
    public ChatMessageDto sendMessage(Long courseId, AuthenticatedUser user, SendChatMessageRequest req) {
        requireMember(courseId, user.id());

        ChatMute activeMute = getActiveMute(courseId, user.id());
        if (activeMute != null) {
            throw new ForbiddenException("You are muted in this course chat.");
        }

        enforceRateLimit(user.id());

        String content = req.content() != null ? req.content().trim() : "";
        if (content.isEmpty()) {
            throw new BadRequestException("Message content cannot be blank.");
        }
        if (content.length() > maxMessageLength) {
            throw new BadRequestException("Message exceeds maximum length of " + maxMessageLength + " characters.");
        }

        Course course = courseRepository.findById(courseId)
                .filter(c -> !c.isDeleted())
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        if (course.isReadOnly()) {
            throw new com.studygenie.backend.exception.ConflictException(
                    "This course chat is archived and read-only.",
                    "COURSE_ARCHIVED"
            );
        }

        Student sender = studentRepository.findById(user.id())
                .orElseThrow(() -> new ResourceNotFoundException("Student not found"));

        // Never allow client to spoof BOT type
        ChatMessageType type = (req.type() == ChatMessageType.QUESTION)
                ? ChatMessageType.QUESTION
                : ChatMessageType.GENERAL;

        Topic topic = null;
        if (req.topicId() != null) {
            topic = topicRepository.findById(req.topicId())
                    .orElseThrow(() -> new ResourceNotFoundException("Topic not found"));
            if (topic.getSyllabus() == null || topic.getSyllabus().getCourse() == null
                    || !topic.getSyllabus().getCourse().getId().equals(courseId)) {
                throw new BadRequestException("Topic does not belong to this course.");
            }
        }

        Long parentId = req.parentId();
        if (parentId != null) {
            ChatMessage parent = chatMessageRepository.findByIdAndCourseId(parentId, courseId)
                    .filter(m -> !m.isDeleted())
                    .orElseThrow(() -> new ResourceNotFoundException("Parent message not found"));
            if (parent.getParentId() != null) {
                throw new BadRequestException("Nested replies beyond one level are not supported.");
            }
            type = parent.getType() == ChatMessageType.BOT ? ChatMessageType.GENERAL : parent.getType();
            if (topic == null) {
                topic = parent.getTopic();
            }
        }

        ChatMessage saved = chatMessageRepository.save(ChatMessage.builder()
                .course(course)
                .sender(sender)
                .content(content)
                .parentId(parentId)
                .topic(topic)
                .type(type)
                .isAnswer(false)
                .pinned(false)
                .build());

        Long ownerId = resolveCourseOwnerId(courseId);
        ChatMessageDto dto = toDto(saved, ownerId, 0L, FeedbackStats.EMPTY);

        broadcastEvent(courseId, new ChatEventDto(
                "MESSAGE_CREATED",
                dto,
                dto.id(),
                dto.parentId(),
                null,
                null,
                null
        ));

        if (notificationService != null) {
            notificationService.notifyChatMessage(course, saved, sender);
        }

        if (GenieChatService.containsGenieTrigger(content)) {
            genieChatService.createAndDispatchPlaceholder(course, saved, user.id());
        }

        return dto;
    }

    @Transactional
    public ChatMessageDto retryGenieMessage(Long courseId, Long messageId, AuthenticatedUser user) {
        requireMember(courseId, user.id());
        ChatMute activeMute = getActiveMute(courseId, user.id());
        if (activeMute != null) {
            throw new ForbiddenException("You are muted in this course chat.");
        }

        ChatMessage botMsg = chatMessageRepository.findByIdAndCourseId(messageId, courseId)
                .filter(m -> !m.isDeleted())
                .orElseThrow(() -> new ResourceNotFoundException("Message not found"));

        if (botMsg.getType() != ChatMessageType.BOT) {
            throw new BadRequestException("Only Genie replies can be retried.");
        }

        return genieChatService.retryBotMessage(courseId, botMsg, user.id());
    }

    @Transactional
    public ChatMessageDto submitGenieFeedback(
            Long courseId,
            Long messageId,
            AuthenticatedUser user,
            GenieFeedbackRequest req) {
        requireMember(courseId, user.id());
        ChatMessage botMsg = chatMessageRepository.findByIdAndCourseId(messageId, courseId)
                .filter(m -> !m.isDeleted())
                .orElseThrow(() -> new ResourceNotFoundException("Message not found"));

        if (botMsg.getType() != ChatMessageType.BOT) {
            throw new BadRequestException("Feedback is only supported on Genie replies.");
        }

        GenieFeedback feedback = genieFeedbackRepository.findByMessageIdAndStudentId(messageId, user.id())
                .orElseGet(() -> GenieFeedback.builder()
                        .messageId(messageId)
                        .courseId(courseId)
                        .studentId(user.id())
                        .build());
        feedback.setHelpful(Boolean.TRUE.equals(req.helpful()));
        genieFeedbackRepository.save(feedback);

        Long ownerId = resolveCourseOwnerId(courseId);
        FeedbackStats stats = loadFeedbackStats(List.of(botMsg), user.id());
        ChatMessageDto dto = toDto(botMsg, ownerId, 0L, stats);

        broadcastEvent(courseId, new ChatEventDto(
                "MESSAGE_UPDATED",
                dto,
                dto.id(),
                dto.parentId(),
                null,
                null,
                null
        ));

        return dto;
    }

    @Transactional
    public void reportWrongGenieAnswer(
            Long courseId,
            Long messageId,
            AuthenticatedUser user,
            ChatReportRequest req) {
        requireMember(courseId, user.id());
        ChatMessage botMsg = chatMessageRepository.findByIdAndCourseId(messageId, courseId)
                .filter(m -> !m.isDeleted())
                .orElseThrow(() -> new ResourceNotFoundException("Message not found"));

        if (botMsg.getType() != ChatMessageType.BOT) {
            throw new BadRequestException("Use standard message reporting for non-Genie messages.");
        }

        if (genieWrongAnswerReportRepository.existsByMessageIdAndReporterId(messageId, user.id())) {
            throw new BadRequestException("You have already reported this Genie answer.");
        }

        genieWrongAnswerReportRepository.save(GenieWrongAnswerReport.builder()
                .messageId(messageId)
                .courseId(courseId)
                .reporterId(user.id())
                .reason(req.reason().trim())
                .details(req.details() != null ? req.details().trim() : null)
                .status("PENDING")
                .messageContentSnapshot(botMsg.getContent())
                .messageAuthorId(botMsg.getSender() != null ? botMsg.getSender().getId() : null)
                .messageAuthorName("Genie")
                .messageCreatedAt(botMsg.getCreatedAt())
                .build());
    }

    @Transactional
    public void deleteMessage(Long courseId, Long messageId, AuthenticatedUser user) {
        if (user.role() != Role.ADMIN && user.role() != Role.MODERATOR) {
            requireMember(courseId, user.id());
        }
        ChatMessage msg = chatMessageRepository.findByIdAndCourseId(messageId, courseId)
                .filter(m -> !m.isDeleted())
                .orElseThrow(() -> new ResourceNotFoundException("Message not found"));

        Long ownerId = resolveCourseOwnerId(courseId);
        boolean isBot = msg.getType() == ChatMessageType.BOT || msg.getSender() == null;
        boolean isSender = !isBot && msg.getSender().getId().equals(user.id());
        if (!isSender && !canModerate(courseId, user, ownerId)) {
            throw new ForbiddenException(isBot
                    ? "Only the course owner or admin/moderator can delete Genie replies."
                    : "You can only delete your own messages.");
        }

        msg.setDeletedAt(LocalDateTime.now());
        chatMessageRepository.save(msg);

        broadcastEvent(courseId, new ChatEventDto(
                "MESSAGE_DELETED",
                null,
                msg.getId(),
                msg.getParentId(),
                null,
                null,
                null
        ));
    }

    @Transactional
    public ChatMessageDto toggleBestAnswer(Long courseId, Long messageId, AuthenticatedUser user) {
        requireMember(courseId, user.id());
        ChatMessage reply = chatMessageRepository.findByIdAndCourseId(messageId, courseId)
                .filter(m -> !m.isDeleted())
                .orElseThrow(() -> new ResourceNotFoundException("Reply not found"));

        if (reply.getType() == ChatMessageType.BOT) {
            throw new BadRequestException("Genie replies cannot be marked as best answer.");
        }
        if (reply.getParentId() == null) {
            throw new BadRequestException("Only thread replies can be marked as the best answer.");
        }

        ChatMessage question = chatMessageRepository.findByIdAndCourseId(reply.getParentId(), courseId)
                .filter(m -> !m.isDeleted())
                .orElseThrow(() -> new ResourceNotFoundException("Parent question not found"));

        Long ownerId = resolveCourseOwnerId(courseId);
        boolean isQuestionAuthor = question.getSender() != null && question.getSender().getId().equals(user.id());
        if (!isQuestionAuthor && !canModerate(courseId, user, ownerId)) {
            throw new ForbiddenException("Only the question author or course moderator can mark the best answer.");
        }

        boolean newState = !reply.isAnswerMarked();
        if (newState) {
            List<ChatMessage> siblings = chatMessageRepository.findRepliesByParentId(courseId, question.getId());
            for (ChatMessage sibling : siblings) {
                if (sibling.isAnswerMarked() && !sibling.getId().equals(reply.getId())) {
                    sibling.setIsAnswer(false);
                    chatMessageRepository.save(sibling);
                }
            }
        }
        reply.setIsAnswer(newState);
        ChatMessage saved = chatMessageRepository.save(reply);
        ChatMessageDto dto = toDto(saved, ownerId, 0L, FeedbackStats.EMPTY);

        broadcastEvent(courseId, new ChatEventDto(
                "ANSWER_MARKED",
                dto,
                dto.id(),
                dto.parentId(),
                null,
                null,
                newState
        ));

        return dto;
    }

    @Transactional
    public ChatMessageDto togglePin(Long courseId, Long messageId, AuthenticatedUser user) {
        requireMember(courseId, user.id());
        Long ownerId = resolveCourseOwnerId(courseId);
        if (!canModerate(courseId, user, ownerId)) {
            throw new ForbiddenException("Only the course owner or admin/moderator can pin messages.");
        }

        ChatMessage msg = chatMessageRepository.findByIdAndCourseId(messageId, courseId)
                .filter(m -> !m.isDeleted())
                .orElseThrow(() -> new ResourceNotFoundException("Message not found"));

        boolean newPinned = !msg.isPinnedMessage();
        msg.setPinned(newPinned);
        ChatMessage saved = chatMessageRepository.save(msg);
        FeedbackStats stats = loadFeedbackStats(List.of(saved), user.id());
        ChatMessageDto dto = toDto(saved, ownerId, 0L, stats);

        broadcastEvent(courseId, new ChatEventDto(
                "MESSAGE_PINNED",
                dto,
                dto.id(),
                dto.parentId(),
                null,
                newPinned,
                null
        ));

        return dto;
    }

    @Transactional
    public void reportMessage(Long courseId, Long messageId, AuthenticatedUser user, ChatReportRequest req) {
        requireMember(courseId, user.id());
        ChatMessage msg = chatMessageRepository.findByIdAndCourseId(messageId, courseId)
                .filter(m -> !m.isDeleted())
                .orElseThrow(() -> new ResourceNotFoundException("Message not found"));

        if (chatReportRepository.existsByMessageIdAndReporterId(msg.getId(), user.id())) {
            throw new BadRequestException("You have already reported this message.");
        }

        String authorName = (msg.getType() == ChatMessageType.BOT || msg.getSender() == null)
                ? "Genie"
                : sanitizeDisplayName(msg.getSender().getFullName());

        chatReportRepository.save(ChatReport.builder()
                .messageId(msg.getId())
                .courseId(courseId)
                .reporterId(user.id())
                .reason(req.reason().trim())
                .details(req.details() != null ? req.details().trim() : null)
                .status("PENDING")
                .messageContentSnapshot(msg.getContent())
                .messageAuthorId(msg.getSender() != null ? msg.getSender().getId() : null)
                .messageAuthorName(authorName)
                .messageCreatedAt(msg.getCreatedAt())
                .build());
    }

    @Transactional
    public ChatMuteDto muteStudent(Long courseId, AuthenticatedUser user, ChatMuteRequest req) {
        if (user.role() != Role.ADMIN && user.role() != Role.MODERATOR) {
            requireMember(courseId, user.id());
        }
        Long ownerId = resolveCourseOwnerId(courseId);
        if (!canModerate(courseId, user, ownerId)) {
            throw new ForbiddenException("Only the course owner or admin/moderator can mute students.");
        }
        if (req.studentId().equals(user.id())) {
            throw new BadRequestException("You cannot mute yourself.");
        }

        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        Student target = studentRepository.findById(req.studentId())
                .orElseThrow(() -> new ResourceNotFoundException("Student not found"));
        Student moderator = studentRepository.findById(user.id())
                .orElseThrow(() -> new ResourceNotFoundException("Moderator not found"));

        LocalDateTime mutedUntil = req.durationMinutes() != null
                ? LocalDateTime.now().plusMinutes(req.durationMinutes())
                : null;

        ChatMute mute = chatMuteRepository.findByCourseIdAndStudentId(courseId, req.studentId())
                .orElseGet(() -> ChatMute.builder().course(course).student(target).build());
        mute.setMutedBy(moderator);
        mute.setReason(req.reason() != null ? req.reason().trim() : null);
        mute.setMutedUntil(mutedUntil);
        ChatMute saved = chatMuteRepository.save(mute);

        broadcastEvent(courseId, new ChatEventDto(
                "USER_MUTED",
                null,
                null,
                null,
                target.getId(),
                null,
                null
        ));

        return toMuteDto(saved);
    }

    @Transactional
    public void unmuteStudent(Long courseId, Long targetStudentId, AuthenticatedUser user) {
        if (user.role() != Role.ADMIN && user.role() != Role.MODERATOR) {
            requireMember(courseId, user.id());
        }
        Long ownerId = resolveCourseOwnerId(courseId);
        if (!canModerate(courseId, user, ownerId)) {
            throw new ForbiddenException("Only the course owner or admin/moderator can unmute students.");
        }
        chatMuteRepository.deleteByCourseIdAndStudentId(courseId, targetStudentId);

        broadcastEvent(courseId, new ChatEventDto(
                "USER_UNMUTED",
                null,
                null,
                null,
                targetStudentId,
                null,
                null
        ));
    }

    @Transactional(readOnly = true)
    public List<ChatMuteDto> getMutedStudents(Long courseId, AuthenticatedUser user) {
        requireMember(courseId, user.id());
        Long ownerId = resolveCourseOwnerId(courseId);
        if (!canModerate(courseId, user, ownerId)) {
            throw new ForbiddenException("Only the course owner or admin/moderator can view muted students.");
        }
        LocalDateTime now = LocalDateTime.now();
        return chatMuteRepository.findAllByCourseIdWithUsers(courseId).stream()
                .filter(m -> m.isActive(now))
                .map(this::toMuteDto)
                .toList();
    }

    @Transactional(readOnly = true)
    public ChatUnreadDto getUnreadCount(Long courseId, AuthenticatedUser user) {
        requireMember(courseId, user.id());
        Optional<ChatReadState> state = chatReadStateRepository.findByCourseIdAndStudentId(courseId, user.id());
        long count = state.map(s -> chatMessageRepository.countUnreadAfter(courseId, s.getLastReadAt(), user.id()))
                .orElseGet(() -> chatMessageRepository.countUnreadAll(courseId, user.id()));
        return new ChatUnreadDto(courseId, count);
    }

    @Transactional
    public void markAsRead(Long courseId, AuthenticatedUser user) {
        requireMember(courseId, user.id());
        ChatReadState state = chatReadStateRepository.findByCourseIdAndStudentId(courseId, user.id())
                .orElseGet(() -> ChatReadState.builder()
                        .courseId(courseId)
                        .studentId(user.id())
                        .build());
        state.setLastReadAt(LocalDateTime.now());
        chatReadStateRepository.save(state);
    }

    @Scheduled(cron = "0 0 3 * * *")
    @Transactional
    public void purgeExpiredMessages() {
        if (retentionDays <= 0) {
            return;
        }
        LocalDateTime cutoff = LocalDateTime.now().minusDays(retentionDays);
        int deleted = chatMessageRepository.deleteOlderThan(cutoff);
        if (deleted > 0) {
            log.info("Purged {} chat messages older than {} days.", deleted, retentionDays);
        }
    }

    private boolean isActiveMember(Long courseId, Long studentId) {
        if (studentId == null) {
            return false;
        }
        if (courseMemberRepository != null) {
            var memberOpt = courseMemberRepository.findByCourseIdAndStudentId(courseId, studentId);
            if (memberOpt.isPresent()) {
                return memberOpt.get().isActive();
            }
        }
        return studentRepository.countEnrollmentByCourseIdAndStudentId(courseId, studentId) > 0;
    }

    private void requireMember(Long courseId, Long studentId) {
        if (!isActiveMember(courseId, studentId)) {
            throw new ForbiddenException("Only students who joined this course can access its chat.");
        }
    }

    private Long resolveCourseOwnerId(Long courseId) {
        return courseRepository.findById(courseId)
                .map(Course::getOwnerId)
                .orElseGet(() -> syllabusRepository.findByCourseId(courseId)
                        .map(Syllabus::getUploadedBy)
                        .map(Student::getId)
                        .orElse(null));
    }

    private boolean canModerate(Long courseId, AuthenticatedUser user, Long ownerId) {
        if (user.role() == Role.ADMIN || user.role() == Role.MODERATOR) {
            return true;
        }
        return ownerId != null && ownerId.equals(user.id());
    }

    private ChatMute getActiveMute(Long courseId, Long studentId) {
        return chatMuteRepository.findByCourseIdAndStudentId(courseId, studentId)
                .filter(m -> m.isActive(LocalDateTime.now()))
                .orElse(null);
    }

    private void enforceRateLimit(Long studentId) {
        long now = System.currentTimeMillis();
        RateWindow window = rateCounters.compute(studentId, (id, existing) -> {
            if (existing == null || now - existing.windowStart >= RATE_WINDOW_MS) {
                return new RateWindow(now, new AtomicInteger(1));
            }
            existing.count.incrementAndGet();
            return existing;
        });
        if (window.count.get() > rateLimitPerMinute) {
            throw new TooManyRequestsException("You are sending messages too fast. Please wait a moment.");
        }
    }

    private Map<Long, Long> loadReplyCounts(List<ChatMessage> messages) {
        if (messages == null || messages.isEmpty()) {
            return Map.of();
        }
        List<Long> ids = messages.stream().map(ChatMessage::getId).toList();
        Map<Long, Long> map = new HashMap<>();
        for (Object[] row : chatMessageRepository.countRepliesByParentIds(ids)) {
            map.put((Long) row[0], ((Number) row[1]).longValue());
        }
        return map;
    }

    private FeedbackStats loadFeedbackStats(List<ChatMessage> messages, Long userId) {
        if (messages == null || messages.isEmpty()) {
            return FeedbackStats.EMPTY;
        }
        List<Long> botIds = messages.stream()
                .filter(m -> m.getType() == ChatMessageType.BOT && m.getId() != null)
                .map(ChatMessage::getId)
                .toList();
        if (botIds.isEmpty()) {
            return FeedbackStats.EMPTY;
        }
        Map<Long, Long> up = new HashMap<>();
        Map<Long, Long> down = new HashMap<>();
        for (Object[] row : genieFeedbackRepository.countByMessageIds(botIds)) {
            Long msgId = (Long) row[0];
            boolean helpful = Boolean.TRUE.equals(row[1]);
            long cnt = ((Number) row[2]).longValue();
            if (helpful) {
                up.put(msgId, cnt);
            } else {
                down.put(msgId, cnt);
            }
        }
        Map<Long, Boolean> mine = new HashMap<>();
        if (userId != null) {
            for (GenieFeedback fb : genieFeedbackRepository.findByMessageIdInAndStudentId(botIds, userId)) {
                mine.put(fb.getMessageId(), fb.getHelpful());
            }
        }
        return new FeedbackStats(up, down, mine);
    }

    private ChatMessageDto toDto(ChatMessage m, Long ownerId, long replyCount, FeedbackStats feedbackStats) {
        Topic topic = m.getTopic();
        if (m.getType() == ChatMessageType.BOT || m.getSender() == null) {
            return new ChatMessageDto(
                    m.getId(),
                    m.getCourse().getId(),
                    null,
                    "Genie",
                    "/genie-mascot.webp",
                    false,
                    m.getContent(),
                    m.getParentId(),
                    topic != null ? topic.getId() : null,
                    topic != null ? topic.getChapterTitle() : null,
                    ChatMessageType.BOT,
                    false,
                    m.isPinnedMessage(),
                    replyCount,
                    m.getCreatedAt(),
                    m.getBotStatus(),
                    genieChatService.parseCitationsJson(m.getCitationsJson()),
                    m.getCachedFromAt(),
                    m.getTriggerMessageId(),
                    feedbackStats.upCounts.getOrDefault(m.getId(), 0L),
                    feedbackStats.downCounts.getOrDefault(m.getId(), 0L),
                    feedbackStats.myFeedback.get(m.getId())
            );
        }

        Student sender = m.getSender();
        boolean anonymized = m.isAnonymized();
        boolean formerMember = anonymized || !isActiveMember(m.getCourse().getId(), sender.getId());
        String senderName = formerMember ? "Former member" : sanitizeDisplayName(sender.getFullName());
        String senderAvatarUrl = formerMember ? null : sender.getAvatarUrl();
        boolean isOwner = !formerMember && ownerId != null && ownerId.equals(sender.getId());
        String content = anonymized ? "[Message removed]" : m.getContent();

        return new ChatMessageDto(
                m.getId(),
                m.getCourse().getId(),
                sender.getId(),
                senderName,
                senderAvatarUrl,
                isOwner,
                content,
                m.getParentId(),
                topic != null ? topic.getId() : null,
                topic != null ? topic.getChapterTitle() : null,
                m.getType(),
                m.isAnswerMarked(),
                m.isPinnedMessage(),
                replyCount,
                m.getCreatedAt(),
                null,
                List.of(),
                null,
                null,
                0L,
                0L,
                null
        );
    }

    private ChatMuteDto toMuteDto(ChatMute mute) {
        return new ChatMuteDto(
                mute.getId(),
                mute.getCourse().getId(),
                mute.getStudent().getId(),
                sanitizeDisplayName(mute.getStudent().getFullName()),
                sanitizeDisplayName(mute.getMutedBy().getFullName()),
                mute.getReason(),
                mute.getMutedUntil(),
                mute.getCreatedAt()
        );
    }

    private String sanitizeDisplayName(String fullName) {
        if (fullName == null || fullName.isBlank()) {
            return "Student";
        }
        return fullName.trim();
    }

    private void broadcastEvent(Long courseId, ChatEventDto event) {
        try {
            messagingTemplate.convertAndSend("/topic/courses/" + courseId + "/chat", event);
        } catch (Exception e) {
            log.warn("Failed to broadcast chat event for course {}: {}", courseId, e.getMessage());
        }
    }

    private record RateWindow(long windowStart, AtomicInteger count) {
    }

    private record FeedbackStats(
            Map<Long, Long> upCounts,
            Map<Long, Long> downCounts,
            Map<Long, Boolean> myFeedback
    ) {
        static final FeedbackStats EMPTY = new FeedbackStats(Map.of(), Map.of(), Map.of());
    }
}
