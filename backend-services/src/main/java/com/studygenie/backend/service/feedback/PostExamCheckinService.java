package com.studygenie.backend.service.feedback;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.dto.feedback.ExamCheckinRequest;
import com.studygenie.backend.dto.feedback.PendingExamCheckinDto;
import com.studygenie.backend.entity.Course;
import com.studygenie.backend.entity.Exam;
import com.studygenie.backend.entity.ExamFeedback;
import com.studygenie.backend.entity.PostExamCheckin;
import com.studygenie.backend.entity.Student;
import com.studygenie.backend.entity.Syllabus;
import com.studygenie.backend.entity.Topic;
import com.studygenie.backend.entity.enums.PostExamCheckinStatus;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.exception.ResourceNotFoundException;
import com.studygenie.backend.repository.CourseRepository;
import com.studygenie.backend.repository.ExamFeedbackRepository;
import com.studygenie.backend.repository.ExamRepository;
import com.studygenie.backend.repository.PostExamCheckinRepository;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.repository.SyllabusRepository;
import com.studygenie.backend.repository.TopicRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

@Service
public class PostExamCheckinService {

    public static final String DEFAULT_TIMEZONE = "Asia/Amman";
    public static final int CHECKIN_WINDOW_DAYS = 3;
    private static final Set<String> ALLOWED_DIFFICULTIES = Set.of("EASY", "MEDIUM", "HARD");
    private static final Logger log = LoggerFactory.getLogger(PostExamCheckinService.class);

    private final ExamRepository examRepository;
    private final PostExamCheckinRepository checkinRepository;
    private final ExamFeedbackRepository feedbackRepository;
    private final StudentRepository studentRepository;
    private final CourseRepository courseRepository;
    private final SyllabusRepository syllabusRepository;
    private final TopicRepository topicRepository;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public PostExamCheckinService(
            ExamRepository examRepository,
            PostExamCheckinRepository checkinRepository,
            ExamFeedbackRepository feedbackRepository,
            StudentRepository studentRepository,
            CourseRepository courseRepository,
            SyllabusRepository syllabusRepository,
            TopicRepository topicRepository) {
        this.examRepository = examRepository;
        this.checkinRepository = checkinRepository;
        this.feedbackRepository = feedbackRepository;
        this.studentRepository = studentRepository;
        this.courseRepository = courseRepository;
        this.syllabusRepository = syllabusRepository;
        this.topicRepository = topicRepository;
    }

    /**
     * Returns at most one pending post-exam check-in: the user's single most recent past exam,
     * only if it occurred within the last 3 days (in the user's saved timezone) and has not
     * already been answered or dismissed. Older exams are never surfaced as fallbacks.
     */
    @Transactional(readOnly = true)
    public Optional<PendingExamCheckinDto> getPendingCheckin(Long userId) {
        ZoneId zoneId = resolveUserZone(userId);
        LocalDate today = LocalDate.now(zoneId);
        LocalDate windowStart = today.minusDays(CHECKIN_WINDOW_DAYS);

        Optional<Exam> mostRecentPastOpt = examRepository
                .findFirstByStudentIdAndDateLessThanOrderByDateDescIdDesc(userId, today);
        if (mostRecentPastOpt.isEmpty()) {
            return Optional.empty();
        }

        Exam exam = mostRecentPastOpt.get();
        if (exam.getDate() == null || exam.getDate().isBefore(windowStart)) {
            return Optional.empty();
        }

        String legacyKey = buildExamEnrollmentKey(exam.getId());
        if (checkinRepository.findByUserIdAndExamId(userId, exam.getId()).isPresent()
                || checkinRepository.findFirstByUserIdAndEnrollmentKey(userId, legacyKey).isPresent()) {
            return Optional.empty();
        }

        Long courseId = exam.getCourseId();
        String courseName = exam.getCourse();
        String courseCode = null;
        List<PendingExamCheckinDto.TopicItem> topics = List.of();

        if (courseId != null) {
            Optional<Course> courseOpt = courseRepository.findById(courseId);
            if (courseOpt.isPresent()) {
                Course course = courseOpt.get();
                courseCode = course.getCode();
                if (courseName == null || courseName.isBlank()) {
                    courseName = course.getName();
                }
            }
            topics = loadCourseTopics(courseId);
        }

        return Optional.of(PendingExamCheckinDto.builder()
                .examId(exam.getId())
                .courseId(courseId)
                .courseName(courseName)
                .courseCode(courseCode)
                .examType(exam.getType())
                .examDate(exam.getDate())
                .topics(topics)
                .build());
    }

    @Transactional
    public void submitCheckin(Long userId, Long examId, ExamCheckinRequest request) {
        if (request == null) {
            throw new BadRequestException("Check-in payload is required.");
        }
        String difficulty = normalizeAndValidateDifficulty(request.getDifficulty());
        Exam exam = requireOwnedExam(userId, examId);

        String courseName = exam.getCourse();
        Long courseId = exam.getCourseId();
        if (courseId != null) {
            Optional<Course> courseOpt = courseRepository.findById(courseId);
            if (courseOpt.isPresent() && (courseName == null || courseName.isBlank())) {
                courseName = courseOpt.get().getName();
            }
        }

        String enrollmentKey = buildExamEnrollmentKey(exam.getId());
        ExamFeedback feedback = feedbackRepository.findByUserIdAndExamId(userId, exam.getId())
                .orElseGet(() -> ExamFeedback.builder()
                        .userId(userId)
                        .examId(exam.getId())
                        .enrollmentKey(enrollmentKey)
                        .celebrationSeen(true)
                        .hardTopicIdsJson("[]")
                        .testedTopicIdsJson("[]")
                        .build());

        feedback.setCourseId(courseId);
        feedback.setCourseName(courseName);
        feedback.setEnrollmentKey(enrollmentKey);
        feedback.setDifficulty(difficulty);
        feedback.setCelebrationSeen(true);

        if (request.getHardTopicIds() != null) {
            feedback.setHardTopicIdsJson(writeLongList(sanitizeIds(request.getHardTopicIds())));
        }
        if (request.getTestedTopicIds() != null) {
            feedback.setTestedTopicIdsJson(writeLongList(sanitizeIds(request.getTestedTopicIds())));
        }
        feedbackRepository.save(feedback);

        PostExamCheckin checkin = checkinRepository.findByUserIdAndExamId(userId, exam.getId())
                .orElseGet(() -> PostExamCheckin.builder()
                        .userId(userId)
                        .examId(exam.getId())
                        .enrollmentKey(enrollmentKey)
                        .build());
        checkin.setStatus(PostExamCheckinStatus.ANSWERED);
        checkinRepository.save(checkin);

        log.info("Saved post-exam check-in ANSWERED for userId={} examId={} difficulty={}",
                userId, examId, difficulty);
    }

    @Transactional
    public void dismissCheckin(Long userId, Long examId) {
        Exam exam = requireOwnedExam(userId, examId);
        String enrollmentKey = buildExamEnrollmentKey(exam.getId());

        PostExamCheckin checkin = checkinRepository.findByUserIdAndExamId(userId, exam.getId())
                .orElseGet(() -> PostExamCheckin.builder()
                        .userId(userId)
                        .examId(exam.getId())
                        .enrollmentKey(enrollmentKey)
                        .status(PostExamCheckinStatus.DISMISSED)
                        .build());

        if (checkin.getStatus() != PostExamCheckinStatus.ANSWERED) {
            checkin.setStatus(PostExamCheckinStatus.DISMISSED);
        }
        checkinRepository.save(checkin);

        log.info("Saved post-exam check-in DISMISSED for userId={} examId={}", userId, examId);
    }

    private Exam requireOwnedExam(Long userId, Long examId) {
        if (examId == null) {
            throw new ResourceNotFoundException("Exam not found.");
        }
        Exam exam = examRepository.findById(examId)
                .orElseThrow(() -> new ResourceNotFoundException("Exam not found."));
        if (exam.getStudent() == null || !Objects.equals(exam.getStudent().getId(), userId)) {
            throw new ResourceNotFoundException("Exam not found.");
        }
        return exam;
    }

    private ZoneId resolveUserZone(Long userId) {
        String rawZone = studentRepository.findById(userId)
                .map(Student::getTimezone)
                .orElse(null);
        if (rawZone != null && !rawZone.isBlank()) {
            try {
                return ZoneId.of(rawZone.trim());
            } catch (DateTimeException ignored) {
                log.warn("Invalid timezone '{}' for userId={}, falling back to {}", rawZone, userId, DEFAULT_TIMEZONE);
            }
        }
        return ZoneId.of(DEFAULT_TIMEZONE);
    }

    private List<PendingExamCheckinDto.TopicItem> loadCourseTopics(Long courseId) {
        Optional<Syllabus> syllabusOpt = syllabusRepository.findByCourseId(courseId);
        if (syllabusOpt.isEmpty()) {
            return List.of();
        }
        return topicRepository.findBySyllabusId(syllabusOpt.get().getId()).stream()
                .sorted(Comparator.comparing(t -> t.getOrderIndex() != null ? t.getOrderIndex() : Integer.MAX_VALUE))
                .map(this::toTopicItem)
                .toList();
    }

    private PendingExamCheckinDto.TopicItem toTopicItem(Topic topic) {
        int minutes;
        if (topic.getCustomMinutes() != null && topic.getCustomMinutes() > 0) {
            minutes = topic.getCustomMinutes();
        } else {
            double hours = topic.getEstimatedHours() != null ? topic.getEstimatedHours() : 0.5;
            minutes = Math.max(1, (int) Math.round(hours * 60.0));
        }
        return PendingExamCheckinDto.TopicItem.builder()
                .id(topic.getId())
                .title(topic.getChapterTitle())
                .estimatedMinutes(minutes)
                .build();
    }

    private String normalizeAndValidateDifficulty(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new BadRequestException("Difficulty is required (EASY, MEDIUM, or HARD).");
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        if (!ALLOWED_DIFFICULTIES.contains(normalized)) {
            throw new BadRequestException("Invalid difficulty value. Must be EASY, MEDIUM, or HARD.");
        }
        return normalized;
    }

    private List<Long> sanitizeIds(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            return List.of();
        }
        return ids.stream()
                .filter(Objects::nonNull)
                .filter(id -> id > 0)
                .collect(java.util.stream.Collectors.collectingAndThen(
                        java.util.stream.Collectors.toCollection(LinkedHashSet::new),
                        List::copyOf
                ));
    }

    private String writeLongList(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            return "[]";
        }
        try {
            return objectMapper.writeValueAsString(ids);
        } catch (Exception e) {
            return "[]";
        }
    }

    public static String buildExamEnrollmentKey(Long examId) {
        return "enroll_exam_" + examId;
    }
}
