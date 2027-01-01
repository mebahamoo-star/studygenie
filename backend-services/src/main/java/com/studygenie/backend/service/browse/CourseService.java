package com.studygenie.backend.service.browse;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.dto.ai.GeneratePlanRequest;
import com.studygenie.backend.dto.ai.PlanResponseData;
import com.studygenie.backend.dto.ai.PlanSummary;
import com.studygenie.backend.dto.ai.PracticeFilePlanInput;
import com.studygenie.backend.dto.ai.SkippedTopic;
import com.studygenie.backend.dto.ai.Task;
import com.studygenie.backend.dto.ai.TopicPlanInput;
import com.studygenie.backend.dto.browse.CourseDto;
import com.studygenie.backend.dto.syllabus.TopicDto;
import com.studygenie.backend.entity.College;
import com.studygenie.backend.entity.Course;
import com.studygenie.backend.entity.Exam;
import com.studygenie.backend.repository.ExamRepository;
import com.studygenie.backend.entity.Flashcard;
import com.studygenie.backend.entity.FlashcardReview;
import com.studygenie.backend.entity.PlanTask;
import com.studygenie.backend.entity.PracticeAttempt;
import com.studygenie.backend.entity.PracticeFile;
import com.studygenie.backend.entity.QuizAttempt;
import com.studygenie.backend.entity.QuizQuestion;
import com.studygenie.backend.entity.Student;
import com.studygenie.backend.entity.StudentTopicCompletion;
import com.studygenie.backend.entity.StudyPlan;
import com.studygenie.backend.entity.Syllabus;
import com.studygenie.backend.entity.SyllabusFile;
import com.studygenie.backend.entity.Topic;
import com.studygenie.backend.entity.University;
import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.entity.enums.CourseType;
import com.studygenie.backend.repository.PracticeAttemptRepository;
import com.studygenie.backend.repository.PracticeFileRepository;
import org.springframework.web.multipart.MultipartFile;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.exception.DuplicateResourceException;
import com.studygenie.backend.exception.ForbiddenException;
import com.studygenie.backend.exception.ResourceNotFoundException;
import com.studygenie.backend.exception.ResourceNotReadyException;
import com.studygenie.backend.exception.UnauthorizedException;
import com.studygenie.backend.repository.CollegeRepository;
import com.studygenie.backend.repository.CourseRepository;
import com.studygenie.backend.repository.FlashcardRepository;
import com.studygenie.backend.repository.FlashcardReviewRepository;
import com.studygenie.backend.repository.PlanTaskRepository;
import com.studygenie.backend.repository.QuizAttemptRepository;
import com.studygenie.backend.repository.QuizQuestionRepository;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.repository.StudentTopicCompletionRepository;
import com.studygenie.backend.repository.StudyPlanRepository;
import com.studygenie.backend.repository.SyllabusFileRepository;
import com.studygenie.backend.repository.SyllabusRepository;
import com.studygenie.backend.repository.TopicRepository;
import com.studygenie.backend.repository.UniversityRepository;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.service.ai.StudyPlanService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class CourseService {

    private final java.util.Map<String, CachedCourses> coursesCache = new java.util.concurrent.ConcurrentHashMap<>();
    private record CachedCourses(long timestamp, List<CourseDto> list) {}


    private static final Logger log = LoggerFactory.getLogger(CourseService.class);

    private final CourseRepository courseRepository;
    private final CollegeRepository collegeRepository;
    private final UniversityRepository universityRepository;
    private final StudentRepository studentRepository;
    private final StudyPlanRepository studyPlanRepository;
    private final PlanTaskRepository planTaskRepository;
    private final StudyPlanService studyPlanService;
    private final TopicRepository topicRepository;
    private final SyllabusRepository syllabusRepository;
    private final FlashcardRepository flashcardRepository;
    private final FlashcardReviewRepository flashcardReviewRepository;
    private final QuizQuestionRepository quizQuestionRepository;
    private final QuizAttemptRepository quizAttemptRepository;
    private final ExamRepository examRepository;
    private final StudentTopicCompletionRepository studentTopicCompletionRepository;
    private final SyllabusFileRepository syllabusFileRepository;
    private final PracticeFileRepository practiceFileRepository;
    private final PracticeAttemptRepository practiceAttemptRepository;
    private final com.studygenie.backend.service.gamification.ActivityService activityService;
    private final ObjectMapper objectMapper = new ObjectMapper();

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private CourseLifecycleService courseLifecycleService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.studygenie.backend.service.settings.UserSettingsService userSettingsService;

    private CourseDto toDto(Course c) {
        if (courseLifecycleService != null) {
            return courseLifecycleService.toCourseDto(c);
        }
        return new CourseDto(c.getId(), c.getName(), c.getCollege() != null ? c.getCollege().getId() : null, c.getStatus(), c.getEffectiveCourseType());
    }

    private void requireWritable(Course course) {
        if (courseLifecycleService != null) {
            courseLifecycleService.requireWritable(course);
        } else if (course.isDeleted() || course.isArchived() || course.isLocked()) {
            throw new com.studygenie.backend.exception.ConflictException("Course is read-only.", "COURSE_READ_ONLY");
        }
    }

    @org.springframework.beans.factory.annotation.Autowired
    public CourseService(CourseRepository courseRepository,
                         CollegeRepository collegeRepository,
                         UniversityRepository universityRepository,
                         StudentRepository studentRepository,
                         StudyPlanRepository studyPlanRepository,
                         PlanTaskRepository planTaskRepository,
                         StudyPlanService studyPlanService,
                         TopicRepository topicRepository,
                         SyllabusRepository syllabusRepository,
                         FlashcardRepository flashcardRepository,
                         FlashcardReviewRepository flashcardReviewRepository,
                         QuizQuestionRepository quizQuestionRepository,
                         QuizAttemptRepository quizAttemptRepository,
                         ExamRepository examRepository,
                         StudentTopicCompletionRepository studentTopicCompletionRepository,
                         SyllabusFileRepository syllabusFileRepository,
                         PracticeFileRepository practiceFileRepository,
                         PracticeAttemptRepository practiceAttemptRepository,
                         @org.springframework.beans.factory.annotation.Autowired(required = false)
                         com.studygenie.backend.service.gamification.ActivityService activityService) {
        this.courseRepository = courseRepository;
        this.collegeRepository = collegeRepository;
        this.universityRepository = universityRepository;
        this.studentRepository = studentRepository;
        this.studyPlanRepository = studyPlanRepository;
        this.planTaskRepository = planTaskRepository;
        this.studyPlanService = studyPlanService;
        this.topicRepository = topicRepository;
        this.syllabusRepository = syllabusRepository;
        this.flashcardRepository = flashcardRepository;
        this.flashcardReviewRepository = flashcardReviewRepository;
        this.quizQuestionRepository = quizQuestionRepository;
        this.quizAttemptRepository = quizAttemptRepository;
        this.examRepository = examRepository;
        this.studentTopicCompletionRepository = studentTopicCompletionRepository;
        this.syllabusFileRepository = syllabusFileRepository;
        this.practiceFileRepository = practiceFileRepository;
        this.practiceAttemptRepository = practiceAttemptRepository;
        this.activityService = activityService;
    }

    public CourseService(CourseRepository courseRepository,
                         CollegeRepository collegeRepository,
                         UniversityRepository universityRepository,
                         StudentRepository studentRepository,
                         StudyPlanRepository studyPlanRepository,
                         PlanTaskRepository planTaskRepository,
                         StudyPlanService studyPlanService,
                         TopicRepository topicRepository,
                         SyllabusRepository syllabusRepository,
                         FlashcardRepository flashcardRepository,
                         FlashcardReviewRepository flashcardReviewRepository,
                         QuizQuestionRepository quizQuestionRepository,
                         QuizAttemptRepository quizAttemptRepository,
                         ExamRepository examRepository,
                         StudentTopicCompletionRepository studentTopicCompletionRepository,
                         SyllabusFileRepository syllabusFileRepository,
                         PracticeFileRepository practiceFileRepository,
                         PracticeAttemptRepository practiceAttemptRepository) {
        this(courseRepository, collegeRepository, universityRepository, studentRepository,
                studyPlanRepository, planTaskRepository, studyPlanService, topicRepository,
                syllabusRepository, flashcardRepository, flashcardReviewRepository,
                quizQuestionRepository, quizAttemptRepository, examRepository,
                studentTopicCompletionRepository, syllabusFileRepository, practiceFileRepository,
                practiceAttemptRepository, null);
    }

    public void clearCoursesCache() {
        coursesCache.clear();
        com.studygenie.backend.controller.v1.ExamController.invalidateChallengesCache();
    }

    @Transactional(readOnly = true)
    public List<CourseDto> getAllCourses() {
        CachedCourses cached = coursesCache.get("all");
        if (cached != null && (System.currentTimeMillis() - cached.timestamp() < 30_000)) {
            return cached.list();
        }
        List<CourseDto> list = courseRepository.findAll().stream()
                .filter(c -> c.getDeletedAt() == null && c.getArchivedAt() == null && c.getStatus() != CourseStatus.DRAFT)
                .map(this::toDto)
                .collect(Collectors.toList());
        coursesCache.put("all", new CachedCourses(System.currentTimeMillis(), list));
        return list;
    }

    @Transactional(readOnly = true)
    public List<CourseDto> getCoursesByCollege(Long collegeId) {
        if (collegeId == null) {
            return getAllCourses();
        }
        String key = "col_" + collegeId;
        CachedCourses cached = coursesCache.get(key);
        if (cached != null && (System.currentTimeMillis() - cached.timestamp() < 30_000)) {
            return cached.list();
        }
        List<CourseDto> list = courseRepository.findByCollegeId(collegeId).stream()
                .filter(c -> c.getDeletedAt() == null && c.getArchivedAt() == null && c.getStatus() != CourseStatus.DRAFT)
                .map(this::toDto)
                .collect(Collectors.toList());
        coursesCache.put(key, new CachedCourses(System.currentTimeMillis(), list));
        return list;
    }

    @Transactional(readOnly = true)
    public List<CourseDto> getMyCourses(Long studentId) {
        Set<Course> courses = new HashSet<>();

        studentRepository.findById(studentId).ifPresent(student -> {
            if (student.getEnrolledCourses() != null) {
                courses.addAll(student.getEnrolledCourses());
            }
        });

        List<StudyPlan> plans = studyPlanRepository.findByStudentId(studentId);
        for (StudyPlan plan : plans) {
            if (plan.getCourse() != null) {
                courses.add(plan.getCourse());
            }
        }

        List<Course> filtered = courses.stream()
                .filter(c -> c.getDeletedAt() == null && c.getStatus() != CourseStatus.DRAFT)
                .toList();
        if (courseLifecycleService != null) {
            return courseLifecycleService.toCourseDtos(filtered);
        }
        return filtered.stream()
                .map(this::toDto)
                .collect(Collectors.toList());
    }

    @Transactional
    public CourseDto enrollCourse(Long studentId, Long courseId) {
        Student student = studentRepository.findById(studentId)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found"));
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        requireWritable(course);

        if (student.getEnrolledCourses() == null) {
            student.setEnrolledCourses(new HashSet<>());
        }
        student.getEnrolledCourses().add(course);
        studentRepository.save(student);
        if (courseLifecycleService != null) {
            courseLifecycleService.ensureActiveMember(course, studentId);
            courseLifecycleService.ensureActiveChat(courseId);
        }
        clearCoursesCache();

        return toDto(course);
    }

    @Transactional
    public void unenrollCourse(Long studentId, Long courseId) {
        Student student = studentRepository.findById(studentId)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found"));
        if (student.getEnrolledCourses() != null) {
            student.getEnrolledCourses().removeIf(c -> c.getId().equals(courseId));
            studentRepository.save(student);
        }

        // Clean up only this student's personal study plan for the course,
        // leaving the shared course, syllabus, topics, and other students intact.
        studyPlanRepository.findByStudentIdAndCourseId(studentId, courseId).ifPresent(plan -> {
            List<PlanTask> tasks = planTaskRepository.findByStudyPlanId(plan.getId());
            if (!tasks.isEmpty()) {
                planTaskRepository.deleteAll(tasks);
            }
            studyPlanRepository.delete(plan);
        });
        clearCoursesCache();
    }

    @Transactional
    public List<CourseDto> syncEnrolledCourses(Long studentId, List<String> courseIdentifiers) {
        Student student = studentRepository.findById(studentId)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found"));

        if (student.getEnrolledCourses() == null) {
            student.setEnrolledCourses(new HashSet<>());
        }

        if (courseIdentifiers != null && !courseIdentifiers.isEmpty()) {
            List<Course> allCourses = courseRepository.findAll();
            for (String idOrName : courseIdentifiers) {
                if (idOrName == null || idOrName.trim().isEmpty()) continue;
                String trimmed = idOrName.trim();
                Course foundCourse = null;
                try {
                    Long cId = Long.parseLong(trimmed);
                    foundCourse = courseRepository.findById(cId).orElse(null);
                } catch (NumberFormatException ignored) {
                }

                if (foundCourse == null) {
                    foundCourse = allCourses.stream()
                            .filter(c -> c.getName() != null && c.getName().equalsIgnoreCase(trimmed))
                            .findFirst()
                            .orElse(null);
                }

                if (foundCourse == null) {
                    try {
                        CourseDto created = createCourse(null, trimmed);
                        foundCourse = courseRepository.findById(created.id()).orElse(null);
                        allCourses = courseRepository.findAll();
                    } catch (Exception e) {
                        log.warn("Could not auto-create course '{}': {}", trimmed, e.getMessage());
                    }
                }

                if (foundCourse != null) {
                    student.getEnrolledCourses().add(foundCourse);
                }
            }
            studentRepository.save(student);
        }

        return getMyCourses(studentId);
    }

    @Transactional(readOnly = true)
    public CourseDto getCourse(Long courseId) {
        Course c = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        return new CourseDto(c.getId(), c.getName(), c.getCollege() != null ? c.getCollege().getId() : null, c.getStatus(), c.getEffectiveCourseType());
    }

    private record CourseAccess(boolean isAdmin, boolean isOwner, boolean isMember, boolean sameUniversity, boolean sameCollege) {}

    private CourseAccess resolveCourseAccess(Course course, Long userId, boolean isAdmin) {
        if (isAdmin) {
            return new CourseAccess(true, true, true, true, true);
        }
        if (userId == null) {
            throw new UnauthorizedException("Unauthorized");
        }
        Student viewer = studentRepository.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("Unauthorized"));

        boolean isOwner = course.getOwnerId() != null && course.getOwnerId().equals(userId);
        if (course.getStatus() == CourseStatus.DRAFT && !isOwner) {
            return new CourseAccess(false, false, false, false, false);
        }
        boolean isEnrolled = viewer.getEnrolledCourses() != null
                && viewer.getEnrolledCourses().stream().anyMatch(c -> c != null && course.getId().equals(c.getId()));
        boolean hasPlan = studyPlanRepository.findByCourseId(course.getId()).stream()
                .anyMatch(sp -> sp.getStudent() != null && userId.equals(sp.getStudent().getId()));
        boolean isSyllabusUploader = syllabusRepository.findByCourseId(course.getId())
                .map(s -> s.getUploadedBy() != null && userId.equals(s.getUploadedBy().getId()))
                .orElse(false);

        Long viewerUniId = viewer.getUniversity() != null ? viewer.getUniversity().getId() : null;
        Long courseUniId = (course.getCollege() != null && course.getCollege().getUniversity() != null)
                ? course.getCollege().getUniversity().getId()
                : null;
        boolean sameUniversity = viewerUniId != null && viewerUniId.equals(courseUniId);

        Long viewerCollegeId = viewer.getEffectiveCollegeId();
        Long courseCollegeId = course.getCollege() != null ? course.getCollege().getId() : null;
        boolean sameCollege = viewerCollegeId != null && viewerCollegeId.equals(courseCollegeId);

        boolean isMember = isOwner || isEnrolled || hasPlan || isSyllabusUploader;
        return new CourseAccess(false, isOwner, isMember, sameUniversity, sameCollege);
    }

    @Transactional(readOnly = true)
    public void requireMemberOrAdmin(Long courseId, Long userId, boolean isAdmin) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        CourseAccess access = resolveCourseAccess(course, userId, isAdmin);
        if (!access.isMember() && !access.isAdmin()) {
            throw new ForbiddenException("Only course members can upload or modify materials for this course");
        }
    }

    public boolean isCourseOwnerOrAdmin(Long courseId, Long userId, boolean isAdmin) {
        if (isAdmin) return true;
        if (courseId == null || userId == null) return false;
        return courseRepository.findById(courseId)
                .map(c -> c.getOwnerId() != null && c.getOwnerId().equals(userId))
                .orElse(false);
    }

    public record SampleTopicPreview(Long id, String title, List<String> keyPoints) {}

    public record PreviewExamDto(Long examId, String examType, LocalDate examDate, String professor) {}

    public record CoursePreviewDto(
            Long id,
            String name,
            Long collegeId,
            String collegeName,
            CourseStatus status,
            int chapterCount,
            int topicCount,
            double estimatedReviewHours,
            int joinedCount,
            Long uploaderId,
            String uploaderName,
            List<String> topicTitles,
            SampleTopicPreview sampleTopic,
            List<PreviewExamDto> exams,
            boolean isMember
    ) {}

    @Transactional(readOnly = true)
    public CoursePreviewDto getCoursePreview(Long courseId, Long userId, boolean isAdmin) {
        Course c = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        CourseAccess access = resolveCourseAccess(c, userId, isAdmin);
        if (!access.isMember() && !(access.sameUniversity() && access.sameCollege()) && !access.isAdmin()) {
            throw new ForbiddenException("You do not have access to preview this course");
        }
        Syllabus syllabus = syllabusRepository.findByCourseIdWithUploader(courseId).orElse(null);
        List<Topic> topics = syllabus != null
                ? topicRepository.findBySyllabusId(syllabus.getId())
                : List.of();
        List<String> titles = topics.stream()
                .map(t -> t.getChapterTitle() != null
                        ? t.getChapterTitle().replaceAll("(?i)\\s*\\(part\\s*\\d+\\)$", "").trim()
                        : "")
                .filter(s -> !s.isBlank())
                .distinct()
                .toList();

        double totalHours = topics.stream()
                .mapToDouble(t -> t.getEstimatedHours() != null && t.getEstimatedHours() > 0 ? t.getEstimatedHours() : 0.5)
                .sum();
        double roundedHours = Math.round(totalHours * 10.0) / 10.0;

        SampleTopicPreview sampleTopic = extractSampleTopicPreview(topics);

        int joinedCount = (int) Math.max(
                studentRepository.countEnrolledStudentsByCourseId(courseId),
                1L
        );

        Long uploaderId = null;
        String uploaderName = "Classmate";
        if (syllabus != null && syllabus.getUploadedBy() != null) {
            Student up = syllabus.getUploadedBy();
            if (up.isShowInCommunityLists()) {
                uploaderId = up.getId();
                uploaderName = (up.getFullName() != null && !up.getFullName().isBlank()) ? up.getFullName().trim() : "Classmate";
            }
        }

        LocalDate today = LocalDate.now();
        Map<String, PreviewExamDto> examsByType = new java.util.LinkedHashMap<>();
        for (Exam ex : examRepository.findAll()) {
            if (ex == null || ex.getDate() == null || ex.getDate().isBefore(today)) continue;
            boolean matches = java.util.Objects.equals(ex.getCourseId(), courseId)
                    || (ex.getCourse() != null && c.getName() != null && ex.getCourse().trim().equalsIgnoreCase(c.getName().trim()));
            if (!matches) continue;
            String type = (ex.getType() != null && !ex.getType().isBlank()) ? ex.getType().trim() : "Exam";
            String key = type.toUpperCase(java.util.Locale.ROOT);
            examsByType.putIfAbsent(key, new PreviewExamDto(ex.getId(), type, ex.getDate(), ex.getProfessor()));
        }

        return new CoursePreviewDto(
                c.getId(),
                c.getName(),
                c.getCollege() != null ? c.getCollege().getId() : null,
                c.getCollege() != null ? c.getCollege().getName() : null,
                c.getStatus(),
                titles.size(),
                topics.size(),
                roundedHours,
                joinedCount,
                uploaderId,
                uploaderName,
                titles,
                sampleTopic,
                new ArrayList<>(examsByType.values()),
                access.isMember()
        );
    }

    private SampleTopicPreview extractSampleTopicPreview(List<Topic> topics) {
        for (Topic t : topics) {
            if (t == null) continue;
            String cleanTitle = t.getChapterTitle() != null
                    ? t.getChapterTitle().replaceAll("(?i)\\s*\\(part\\s*\\d+\\)$", "").trim()
                    : "Sample Topic";
            List<String> keyPoints = new ArrayList<>();
            if (t.getReviewDataJson() != null && !t.getReviewDataJson().isBlank()) {
                try {
                    com.fasterxml.jackson.databind.JsonNode root = objectMapper.readTree(t.getReviewDataJson());
                    com.fasterxml.jackson.databind.JsonNode kp = root.get("keyPoints");
                    if (kp != null && kp.isArray()) {
                        for (com.fasterxml.jackson.databind.JsonNode item : kp) {
                            String text = item.asText("").trim();
                            if (!text.isBlank()) {
                                keyPoints.add(text);
                                if (keyPoints.size() >= 4) break;
                            }
                        }
                    }
                } catch (Exception ignored) {}
            }
            if (keyPoints.isEmpty() && t.getContentExcerpt() != null && !t.getContentExcerpt().isBlank()) {
                for (String line : t.getContentExcerpt().split("\\r?\\n")) {
                    String cleaned = line.replaceAll("^[•\\-*\\d.)\\s]+", "").trim();
                    if (cleaned.length() >= 8) {
                        keyPoints.add(cleaned.length() > 140 ? cleaned.substring(0, 140) + "..." : cleaned);
                        if (keyPoints.size() >= 3) break;
                    }
                }
            }
            if (!keyPoints.isEmpty()) {
                return new SampleTopicPreview(t.getId(), cleanTitle, keyPoints);
            }
        }
        return null;
    }

    @Transactional(readOnly = true)
    public List<TopicDto> getCourseTopics(Long courseId) {
        return getCourseTopics(courseId, null, true, false);
    }

    @Transactional(readOnly = true)
    public List<TopicDto> getCourseTopics(Long courseId, Long userId, boolean isAdmin, boolean preview) {
        Course c = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        CourseAccess access = resolveCourseAccess(c, userId, isAdmin);
        if (!access.isMember() && !access.isAdmin()) {
            throw new ForbiddenException("Join this course to view full topic content");
        }
        Syllabus cSyllabus = syllabusRepository.findByCourseId(c.getId()).orElse(null);
        if (c.getStatus() == CourseStatus.NO_SYLLABUS || cSyllabus == null) {
            throw new ResourceNotFoundException("This course has no syllabus yet.", "NO_SYLLABUS");
        }
        if (c.getStatus() != CourseStatus.READY) {
            throw new ResourceNotReadyException("Course syllabus is not ready yet.", "SYLLABUS_NOT_READY");
        }
        List<Topic> allTopics = topicRepository.findBySyllabusId(cSyllabus.getId());
        java.util.Map<String, Topic> uniqueMap = new java.util.LinkedHashMap<>();
        for (Topic t : allTopics) {
            String norm = t.getChapterTitle() == null ? "" : t.getChapterTitle()
                    .replaceAll("(?i)\\s*\\(part\\s*\\d+\\)$", "")
                    .replaceAll("(?i)^chapter\\s*\\d+[:\\s.-]*", "")
                    .trim()
                    .toLowerCase();
            if (!uniqueMap.containsKey(norm)) {
                uniqueMap.put(norm, t);
            }
        }
        boolean stripContent = preview || !access.isMember();
        return uniqueMap.values().stream()
                .map(t -> new TopicDto(
                        t.getId(),
                        t.getChapterTitle().replaceAll("(?i)\\s*\\(part\\s*\\d+\\)$", "").trim(),
                        t.getOrderIndex(),
                        t.getEstimatedHours(),
                        stripContent ? null : t.getContentExcerpt(),
                        t.getComplexity() != null ? t.getComplexity() : "medium",
                        t.getIsCore() != null ? t.getIsCore() : (t.getImportance() == null || t.getImportance() >= 3),
                        t.getCustomMinutes(),
                        stripContent ? null : t.getReviewDataJson(),
                        t.getSlideCount()))
                .collect(Collectors.toList());
    }

    @Transactional
    public TopicDto updateTopicDuration(Long courseId, Long topicId, Integer minutes) {
        Topic topic = topicRepository.findById(topicId)
                .orElseThrow(() -> new ResourceNotFoundException("Topic not found"));
        if (topic.getSyllabus() == null
                || topic.getSyllabus().getCourse() == null
                || !topic.getSyllabus().getCourse().getId().equals(courseId)) {
            throw new BadRequestException("Topic does not belong to the specified course");
        }
        int safeMins = Math.max(1, Math.min(240, minutes != null ? minutes : 10));
        topic.setCustomMinutes(safeMins);
        topic.setEstimatedHours(Math.round((safeMins / 60.0) * 100.0) / 100.0);
        topic = topicRepository.save(topic);
        return new TopicDto(
                topic.getId(),
                topic.getChapterTitle(),
                topic.getOrderIndex(),
                topic.getEstimatedHours(),
                topic.getContentExcerpt(),
                topic.getComplexity() != null ? topic.getComplexity() : "medium",
                topic.getIsCore() != null ? topic.getIsCore() : true,
                topic.getCustomMinutes(),
                topic.getReviewDataJson(),
                topic.getSlideCount());
    }

    @Transactional(readOnly = true)
    public SyllabusFile getSyllabusFile(Long courseId, String fileName, Long userId, boolean isAdmin) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));

        CourseAccess access = resolveCourseAccess(course, userId, isAdmin);
        if (!access.isMember() && !access.isAdmin()) {
            throw new ForbiddenException("Only course members can access uploaded course files");
        }

        if (fileName != null && !fileName.isBlank()) {
            return syllabusFileRepository.findByCourseIdAndFileNameIgnoreCase(courseId, fileName.trim())
                    .orElseThrow(() -> new ResourceNotFoundException(
                            "File '" + fileName.trim() + "' not found for this course"));
        }
        return syllabusFileRepository.findFirstByCourseIdOrderByUploadedAtDesc(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("PDF file not found for this course"));
    }

    @Transactional
    public void deleteSyllabusFile(Long courseId, String fileName, Long userId, boolean isAdmin) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        CourseAccess access = resolveCourseAccess(course, userId, isAdmin);
        if (!access.isOwner() && !access.isAdmin()) {
            throw new ForbiddenException("Only the course owner or an admin can delete uploaded files");
        }
        if (fileName == null || fileName.isBlank()) {
            throw new BadRequestException("File name is required");
        }
        SyllabusFile sf = syllabusFileRepository.findByCourseIdAndFileNameIgnoreCase(courseId, fileName.trim())
                .orElseThrow(() -> new ResourceNotFoundException("File '" + fileName.trim() + "' not found for this course"));
        syllabusFileRepository.delete(sf);
        if (courseLifecycleService != null) {
            courseLifecycleService.recordFileDeletionLog(courseId, userId, isAdmin, sf.getFileName());
        }
    }

    private Student resolveCurrentStudent() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() instanceof AuthenticatedUser user && user.id() != null) {
            return studentRepository.findById(user.id()).orElse(null);
        }
        return null;
    }

    @Transactional
    public TopicDto addTopic(Long courseId, String chapterTitle, Double estimatedHours) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));

        Syllabus syllabus = syllabusRepository.findByCourseId(course.getId()).orElse(null);
        if (syllabus == null) {
            syllabus = syllabusRepository.findByCourseId(course.getId()).orElse(null);
            if (syllabus == null) {
                Student uploader = resolveCurrentStudent();
                syllabus = Syllabus.builder()
                        .course(course)
                        .uploadedBy(uploader)
                        .createdAt(LocalDateTime.now())
                        .build();
                syllabus = syllabusRepository.save(syllabus);
            } else if (syllabus.getUploadedBy() == null) {
                Student uploader = resolveCurrentStudent();
                if (uploader != null) {
                    syllabus.setUploadedBy(uploader);
                    syllabus = syllabusRepository.save(syllabus);
                }
            }

        } else if (syllabus.getUploadedBy() == null) {
            Student uploader = resolveCurrentStudent();
            if (uploader != null) {
                syllabus.setUploadedBy(uploader);
                syllabus = syllabusRepository.save(syllabus);
            }
        }

        List<Topic> existingTopics = topicRepository.findBySyllabusId(syllabus.getId());
        String normIncoming = chapterTitle.trim()
                .replaceAll("(?i)\\s*\\(part\\s*\\d+\\)$", "")
                .replaceAll("(?i)^chapter\\s*\\d+[:\\s.-]*", "")
                .toLowerCase();
        for (Topic et : existingTopics) {
            String normEt = et.getChapterTitle() == null ? "" : et.getChapterTitle()
                    .replaceAll("(?i)\\s*\\(part\\s*\\d+\\)$", "")
                    .replaceAll("(?i)^chapter\\s*\\d+[:\\s.-]*", "")
                    .toLowerCase();
            if (normEt.equals(normIncoming)) {
                return new TopicDto(et.getId(), et.getChapterTitle(), et.getOrderIndex(), et.getEstimatedHours(), et.getContentExcerpt());
            }
        }
        int nextOrder = existingTopics.stream()
                .mapToInt(Topic::getOrderIndex)
                .max()
                .orElse(0) + 1;

        double hrs = (estimatedHours != null && estimatedHours >= 0.5) ? estimatedHours : 2.0;

        Topic topic = Topic.builder()
                .syllabus(syllabus)
                .chapterTitle(chapterTitle.trim())
                .orderIndex(nextOrder)
                .estimatedHours(hrs)
                .build();
        topic = topicRepository.save(topic);

        course.setStatus(CourseStatus.READY);
        courseRepository.save(course);

        return new TopicDto(topic.getId(), topic.getChapterTitle(), topic.getOrderIndex(), topic.getEstimatedHours());
    }

    @Transactional
    public void deleteTopicCascade(Topic topic) {
        if (topic == null || topic.getId() == null) return;
        Long topicId = topic.getId();

        try {
            List<QuizQuestion> questions = quizQuestionRepository.findByTopicId(topicId);
            for (QuizQuestion q : questions) {
                List<QuizAttempt> attempts = quizAttemptRepository.findByQuestionId(q.getId());
                if (!attempts.isEmpty()) {
                    quizAttemptRepository.deleteAll(attempts);
                }
            }
            if (!questions.isEmpty()) {
                quizQuestionRepository.deleteAll(questions);
            }
        } catch (Exception e) {
            log.warn("Error deleting quiz questions/attempts for topic {}: {}", topicId, e.getMessage());
        }

        try {
            List<Flashcard> cards = flashcardRepository.findByTopicId(topicId);
            for (Flashcard f : cards) {
                List<FlashcardReview> reviews = flashcardReviewRepository.findByFlashcardId(f.getId());
                if (!reviews.isEmpty()) {
                    flashcardReviewRepository.deleteAll(reviews);
                }
            }
            if (!cards.isEmpty()) {
                flashcardRepository.deleteAll(cards);
            }
        } catch (Exception e) {
            log.warn("Error deleting flashcards/reviews for topic {}: {}", topicId, e.getMessage());
        }

        try {
            List<PlanTask> tasks = planTaskRepository.findByTopicId(topicId);
            if (!tasks.isEmpty()) {
                planTaskRepository.deleteAll(tasks);
            }
        } catch (Exception e) {
            log.warn("Error deleting plan tasks for topic {}: {}", topicId, e.getMessage());
        }

        topicRepository.delete(topic);
    }

    @Transactional
    public void verifyCanModifySyllabusOrTopics(Long courseId, com.studygenie.backend.security.AuthenticatedUser userDetails) {
        if (userDetails == null || userDetails.id() == null) {
            throw new com.studygenie.backend.exception.UnauthorizedException("Unauthorized");
        }
        com.studygenie.backend.entity.enums.Role role = userDetails.role();
        if (role == com.studygenie.backend.entity.enums.Role.ADMIN
                || role == com.studygenie.backend.entity.enums.Role.MODERATOR) {
            return;
        }
        long totalEnrolled = studentRepository.countEnrolledStudentsByCourseId(courseId);
        if (totalEnrolled > 1) {
            throw new com.studygenie.backend.exception.ForbiddenException(
                    "Only an admin or moderator can delete topics or reset the syllabus of a shared course with multiple students.");
        }
        long callerEnrolled = studentRepository.countEnrollmentByCourseIdAndStudentId(courseId, userDetails.id());
        if (callerEnrolled == 1) {
            return;
        }
        Syllabus syllabus = syllabusRepository.findByCourseId(courseId).orElse(null);
        if (totalEnrolled == 0 && syllabus != null && syllabus.getUploadedBy() != null
                && userDetails.id().equals(syllabus.getUploadedBy().getId())) {
            return;
        }
        throw new com.studygenie.backend.exception.ForbiddenException(
                "You must be the sole enrolled student or an admin/moderator to modify this course's syllabus or topics.");
    }

    @Transactional
    public void deleteTopic(Long courseId, Long topicId) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));

        Topic topic = topicRepository.findById(topicId)
                .orElseThrow(() -> new ResourceNotFoundException("Topic not found"));

        if (!topic.getSyllabus().getCourse().getId().equals(course.getId())) {
            throw new IllegalArgumentException("Topic does not belong to this course");
        }

        Long syllabusId = topic.getSyllabus().getId();
        deleteTopicCascade(topic);

        List<Topic> remaining = topicRepository.findBySyllabusId(syllabusId);
        if (remaining.isEmpty()) {
            course.setStatus(CourseStatus.NO_SYLLABUS);
            courseRepository.save(course);
        }
    }

    @Transactional
    public void deleteSyllabus(Long courseId) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));

        Syllabus syllabus = syllabusRepository.findByCourseId(course.getId()).orElse(null);
        if (syllabus == null) {
            syllabus = syllabusRepository.findByCourseId(courseId).orElse(null);
        }

        if (syllabus != null) {
            List<Topic> topics = topicRepository.findBySyllabusId(syllabus.getId());
            for (Topic t : topics) {
                deleteTopicCascade(t);
            }

            syllabusRepository.delete(syllabus);
        }

        course.setStatus(CourseStatus.NO_SYLLABUS);
        courseRepository.save(course);
        log.info("Reset syllabus for course '{}' (ID: {}) successfully", course.getName(), courseId);
    }

    @Transactional
    public void deleteCourse(Long courseId) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));

        long enrolledCount = studentRepository.countEnrolledStudentsByCourseId(courseId);
        if (enrolledCount > 0) {
            throw new BadRequestException(
                    "Cannot delete a shared course while students are still enrolled. Unenroll from it instead.");
        }

        // Delete associated study plans and their tasks
        List<StudyPlan> plans = studyPlanRepository.findByCourseId(courseId);
        for (StudyPlan plan : plans) {
            List<PlanTask> tasks = planTaskRepository.findByStudyPlanId(plan.getId());
            if (!tasks.isEmpty()) {
                planTaskRepository.deleteAll(tasks);
            }
            studyPlanRepository.delete(plan);
        }

        // Delete associated syllabus and its topics
        Syllabus syllabus = syllabusRepository.findByCourseId(course.getId()).orElse(null);
        if (syllabus == null) {
            syllabus = syllabusRepository.findByCourseId(courseId).orElse(null);
        }
        if (syllabus != null) {
            List<Topic> topics = topicRepository.findBySyllabusId(syllabus.getId());
            for (Topic t : topics) {
                deleteTopicCascade(t);
            }

            syllabusRepository.delete(syllabus);
        }

        // Remove enrollment from all students
        List<Student> enrolledStudents = studentRepository.findAll();
        for (Student s : enrolledStudents) {
            if (s.getEnrolledCourses() != null && s.getEnrolledCourses().removeIf(c -> c.getId().equals(courseId))) {
                studentRepository.save(s);
            }
        }

        // Delete course
        courseRepository.delete(course);
        log.info("Deleted course '{}' (ID: {}) successfully", course.getName(), courseId);
    }

    @Transactional
    public CourseDto createCourse(Long collegeId, String name) {
        return createCourse(collegeId, name, CourseType.THEORY, null);
    }

    @Transactional
    public CourseDto createCourse(Long collegeId, String name, CourseType courseType) {
        return createCourse(collegeId, name, courseType, null);
    }

    @Transactional
    public CourseDto createCourse(Long collegeId, String name, CourseType courseType, Long creatorId) {
        College college = null;
        if (collegeId != null) {
            college = collegeRepository.findById(collegeId).orElse(null);
        }
        if (college == null) {
            college = collegeRepository.findById(1L).orElseGet(() -> {
                List<College> all = collegeRepository.findAll();
                return all.isEmpty() ? null : all.get(0);
            });
        }
        if (college == null) {
            University uni = universityRepository.findAll().stream().findFirst().orElseGet(() ->
                    universityRepository.save(University.builder().name("General University").build())
            );
            college = collegeRepository.save(College.builder().name("College of Computing").university(uni).build());
        }

        List<Course> existingCourses = courseRepository.findByCollegeId(college.getId());
        for (Course ec : existingCourses) {
            if (ec.getName().equalsIgnoreCase(name.trim())) {
                return toDto(ec);
            }
        }

        CourseType resolvedType = courseType != null ? courseType : CourseType.THEORY;
        Course course = Course.builder()
                .name(name.trim())
                .college(college)
                .status(CourseStatus.NO_SYLLABUS)
                .courseType(resolvedType)
                .ownerId(creatorId)
                .build();

        try {
            course = courseRepository.save(course);
            courseRepository.flush();
        } catch (DataIntegrityViolationException e) {
            for (Course ec : courseRepository.findByCollegeId(college.getId())) {
                if (ec.getName().equalsIgnoreCase(name.trim())) {
                    return toDto(ec);
                }
            }
            throw new DuplicateResourceException("Course with this name already exists in this college");
        }

        if (courseLifecycleService != null) {
            courseLifecycleService.onCourseCreated(course, creatorId);
        }
        clearCoursesCache();
        return toDto(course);
    }

    @Transactional
    public CourseDto updateCourseType(Long courseId, CourseType courseType) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        requireWritable(course);
        course.setCourseType(courseType != null ? courseType : CourseType.THEORY);
        course = courseRepository.save(course);
        clearCoursesCache();
        return toDto(course);
    }

    public record AutoDailyTimeEstimate(
            int totalMinutes,
            int studyDays,
            int dailyMinutes,
            boolean exceedsMax,
            boolean zeroStudyDays,
            int unfinishedTopicCount,
            int reviewMinutes,
            double reviewShare,
            int otherPlansDailyMinutes
    ) {}

    private int estimateTopicStudyMinutes(Topic t, String mode) {
        if (t.getCustomMinutes() != null && t.getCustomMinutes() > 0) {
            return t.getCustomMinutes();
        }
        String comp = t.getComplexity() != null ? t.getComplexity().trim().toLowerCase() : "medium";
        boolean survival = "SURVIVAL".equalsIgnoreCase(mode);
        return switch (comp) {
            case "light" -> survival ? 3 : 5;
            case "heavy" -> survival ? 10 : 15;
            default -> survival ? 5 : 10;
        };
    }

    private static final java.time.ZoneId DEFAULT_APP_ZONE = java.time.ZoneId.of("Asia/Amman");

    private LocalDate resolveEffectiveToday(LocalDate clientToday) {
        return clientToday != null ? clientToday : LocalDate.now(DEFAULT_APP_ZONE);
    }

    @Transactional(readOnly = true)
    public AutoDailyTimeEstimate estimateAutoDailyTime(
            Long courseId,
            Long userId,
            LocalDate examDate,
            LocalDate clientToday,
            List<Long> selectedTopicIds,
            List<Integer> requestedRestWeekdays,
            String mode) {
        LocalDate effectiveToday = resolveEffectiveToday(clientToday);
        if (examDate == null || examDate.isBefore(effectiveToday)) {
            throw new BadRequestException("Exam date cannot be in the past.");
        }
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        Syllabus courseSyllabus = syllabusRepository.findByCourseId(course.getId()).orElse(null);
        if (course.getStatus() == CourseStatus.NO_SYLLABUS || courseSyllabus == null) {
            throw new ResourceNotFoundException("This course has no syllabus yet.", "NO_SYLLABUS");
        }

        String effMode = mode != null && !mode.isBlank() ? mode.toUpperCase() : "NORMAL";
        List<Integer> restWeekdays = resolveAndValidateRestWeekdays(requestedRestWeekdays, null);
        Set<Integer> restSet = new HashSet<>(restWeekdays);

        List<Topic> syllabusTopics = topicRepository.findBySyllabusId(courseSyllabus.getId());
        Set<Long> completedTopicIds = new HashSet<>(
                studentTopicCompletionRepository.findCompletedTopicIdsByStudentIdAndCourseId(userId, courseId)
        );

        int rawMinutes = 0;
        int unfinishedCount = 0;
        for (Topic t : syllabusTopics) {
            if (selectedTopicIds != null && !selectedTopicIds.isEmpty() && !selectedTopicIds.contains(t.getId())) {
                continue;
            }
            if (completedTopicIds.contains(t.getId())) {
                continue;
            }
            boolean isCore = t.getIsCore() != null ? t.getIsCore() : (t.getImportance() == null || t.getImportance() >= 3);
            if ("SURVIVAL".equals(effMode) && !isCore) {
                continue;
            }
            rawMinutes += estimateTopicStudyMinutes(t, effMode);
            unfinishedCount++;
        }

        // total time = review minutes / review share (Theory 0.8, Mixed 0.5, Problem-solving 0.3)
        // plus any pending incomplete practice/redo-mistakes tasks scheduled before the exam
        CourseType cType = course.getEffectiveCourseType();
        double reviewShare = switch (cType) {
            case PROBLEM_SOLVING -> 0.3;
            case MIXED -> 0.5;
            case THEORY -> 0.8;
        };
        int pendingPracticeMinutes = 0;
        List<StudyPlan> activePlans = studyPlanRepository.findAllByStudentIdAndCourseIdOrderByExamDateAsc(userId, courseId);
        for (StudyPlan sp : activePlans) {
            if (Boolean.TRUE.equals(sp.getArchived())) continue;
            for (PlanTask pt : planTaskRepository.findByStudyPlanId(sp.getId())) {
                if (Boolean.TRUE.equals(pt.getIsCompleted())) continue;
                String tType = pt.getTaskType() != null ? pt.getTaskType().toUpperCase() : "STUDY";
                if ("REDO_MISTAKES".equals(tType) || "PRACTICE_SET".equals(tType) || "TIMED_MOCK_EXAM".equals(tType)) {
                    pendingPracticeMinutes += (pt.getMinutes() != null && pt.getMinutes() > 0 ? pt.getMinutes() : 25);
                }
            }
        }

        int totalMinutes = (int) Math.ceil(rawMinutes / reviewShare) + pendingPracticeMinutes;

        int studyDays = 0;
        long daysBetween = java.time.temporal.ChronoUnit.DAYS.between(effectiveToday, examDate);
        LocalDate lastStudyDate = daysBetween == 0 ? effectiveToday : examDate.minusDays(1);
        if (daysBetween == 0) {
            studyDays = 1;
        } else if (daysBetween <= 3) {
            studyDays = (int) daysBetween;
        } else {
            for (LocalDate d = effectiveToday; !d.isAfter(lastStudyDate); d = d.plusDays(1)) {
                int pyWeekday = d.getDayOfWeek().getValue() - 1; // 0=Mon..6=Sun
                if (!restSet.contains(pyWeekday)) {
                    studyDays++;
                }
            }
        }

        Map<String, Integer> otherLoadByDate = computeExistingLoadByDate(userId, null, examDate, effectiveToday, lastStudyDate);
        int maxOtherDaily = otherLoadByDate.values().stream().mapToInt(Integer::intValue).max().orElse(0);

        if (studyDays <= 0) {
            return new AutoDailyTimeEstimate(totalMinutes, 0, 0, true, true, unfinishedCount, rawMinutes, reviewShare, maxOtherDaily);
        }

        int rawDaily = (int) Math.ceil((double) totalMinutes / studyDays);
        int dailyMinutes = Math.max(15, (int) (Math.ceil(rawDaily / 5.0) * 5));
        boolean exceedsMax = (dailyMinutes + maxOtherDaily) > 480;
        return new AutoDailyTimeEstimate(totalMinutes, studyDays, dailyMinutes, exceedsMax, false, unfinishedCount, rawMinutes, reviewShare, maxOtherDaily);
    }

    private Map<String, Integer> computeExistingLoadByDate(
            Long userId,
            Long excludePlanId,
            LocalDate currentExamDate,
            LocalDate fromDate,
            LocalDate toDate) {
        Map<String, Integer> load = new HashMap<>();
        if (userId == null || fromDate == null || toDate == null || toDate.isBefore(fromDate)) {
            return load;
        }
        List<PlanTaskRepository.ScheduledLoadRow> rows = planTaskRepository.findIncompleteTaskLoadByStudent(
                userId, excludePlanId, currentExamDate, fromDate, toDate);
        for (PlanTaskRepository.ScheduledLoadRow row : rows) {
            LocalDate d = row.getScheduledDate();
            if (d != null) {
                int mins = row.getMinutes() != null && row.getMinutes() > 0 ? row.getMinutes() : 15;
                load.merge(d.toString(), mins, Integer::sum);
            }
        }
        return load;
    }

    private double resolveAndValidateDailyHours(
            Double requestedDailyHours,
            Double persistedDailyHours,
            Boolean autoDailyTime,
            Long courseId,
            Long userId,
            LocalDate examDate,
            LocalDate effectiveToday,
            List<Long> selectedTopicIds,
            List<Integer> restWeekdays,
            String mode) {
        if (Boolean.TRUE.equals(autoDailyTime)) {
            AutoDailyTimeEstimate est = estimateAutoDailyTime(
                    courseId, userId, examDate, effectiveToday, selectedTopicIds, restWeekdays, mode
            );
            int maxAllowedMinutes = Math.max(15, 480 - Math.max(0, est.otherPlansDailyMinutes()));
            int targetMinutes = est.zeroStudyDays()
                    ? maxAllowedMinutes
                    : Math.min(maxAllowedMinutes, Math.max(15, est.dailyMinutes()));
            return Math.round((targetMinutes / 60.0) * 100.0) / 100.0;
        }
        double eff = requestedDailyHours != null
                ? requestedDailyHours
                : (persistedDailyHours != null ? persistedDailyHours : 2.0);
        if (eff < 0.25 || eff > 8.0) {
            throw new BadRequestException("Daily study time must be between 15 minutes (0.25h) and 8 hours (8.0h).");
        }
        return eff;
    }

    @Transactional
    public PlanResponseData joinCourseOnly(Long courseId, Long userId, LocalDate examDate, String examType, LocalDate clientToday) {
        String normExamType = normalizeExamType(examType);
        LocalDate effectiveToday = resolveEffectiveToday(clientToday);
        if (examDate == null || examDate.isBefore(effectiveToday)) {
            throw new BadRequestException("Exam date cannot be in the past.");
        }

        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        requireWritable(course);

        Syllabus courseSyllabus = syllabusRepository.findByCourseId(course.getId()).orElse(null);
        if (course.getStatus() == CourseStatus.NO_SYLLABUS || courseSyllabus == null) {
            throw new ResourceNotFoundException("This course has no syllabus yet.", "NO_SYLLABUS");
        }
        if (course.getStatus() != CourseStatus.READY) {
            throw new ResourceNotReadyException("Course syllabus is not ready yet.", "SYLLABUS_NOT_READY");
        }

        Student student = studentRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found"));
        if (student.getEnrolledCourses() == null) {
            student.setEnrolledCourses(new HashSet<>());
        }
        student.getEnrolledCourses().add(course);
        studentRepository.save(student);

        if (courseLifecycleService != null) {
            courseLifecycleService.ensureActiveMember(course, userId);
            courseLifecycleService.ensureActiveChat(courseId);
        }

        if (examRepository.findFirstByStudentIdAndCourseIdAndTypeIgnoreCase(userId, courseId, normExamType).isEmpty()) {
            examRepository.save(Exam.builder()
                    .student(student)
                    .courseId(courseId)
                    .course(course.getName())
                    .type(normExamType)
                    .date(examDate)
                    .build());
        }
        clearCoursesCache();

        return new PlanResponseData(
                List.of(),
                List.of(),
                new com.studygenie.backend.dto.ai.PlanSummary("NORMAL", 0, 0, 0, 0, 0, true, List.of())
        );
    }

    @Transactional
    public PlanResponseData joinChallenge(Long courseId, Long userId, LocalDate examDate, Double dailyHours, String mode) {
        return joinChallenge(courseId, userId, examDate, dailyHours, mode, null);
    }

    @Transactional
    public PlanResponseData joinChallenge(Long courseId, Long userId, LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds) {
        return joinChallenge(courseId, userId, examDate, dailyHours, mode, selectedTopicIds, null, null);
    }

    @Transactional
    public PlanResponseData joinChallenge(Long courseId, Long userId, LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds, List<Integer> requestedRestWeekdays) {
        return joinChallenge(courseId, userId, examDate, dailyHours, mode, selectedTopicIds, requestedRestWeekdays, null);
    }

    @Transactional
    public PlanResponseData joinChallenge(Long courseId, Long userId, LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds, List<Integer> requestedRestWeekdays, Map<Integer, Double> requestedWeekdayHours) {
        return joinChallenge(courseId, userId, examDate, dailyHours, mode, selectedTopicIds, requestedRestWeekdays, requestedWeekdayHours, null);
    }

    @Transactional
    public PlanResponseData joinChallenge(Long courseId, Long userId, LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds, List<Integer> requestedRestWeekdays, Map<Integer, Double> requestedWeekdayHours, String examType) {
        return joinChallenge(courseId, userId, examDate, dailyHours, mode, selectedTopicIds, requestedRestWeekdays, requestedWeekdayHours, examType, false);
    }

    @Transactional
    public PlanResponseData joinChallenge(Long courseId, Long userId, LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds, List<Integer> requestedRestWeekdays, Map<Integer, Double> requestedWeekdayHours, String examType, Boolean autoDailyTime) {
        return joinChallenge(courseId, userId, examDate, dailyHours, mode, selectedTopicIds, requestedRestWeekdays, requestedWeekdayHours, examType, autoDailyTime, null);
    }

    @Transactional
    public PlanResponseData joinChallenge(Long courseId, Long userId, LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds, List<Integer> requestedRestWeekdays, Map<Integer, Double> requestedWeekdayHours, String examType, Boolean autoDailyTime, LocalDate clientToday) {
        String normExamType = normalizeExamType(examType);
        LocalDate effectiveToday = resolveEffectiveToday(clientToday);
        if (examDate == null || examDate.isBefore(effectiveToday)) {
            throw new BadRequestException("Exam date cannot be in the past.");
        }

        Map<Integer, Double> savedWeekdayHours = (requestedWeekdayHours == null && dailyHours == null && !Boolean.TRUE.equals(autoDailyTime) && userSettingsService != null)
                ? userSettingsService.getSavedWeekdayHours(userId).orElse(null)
                : null;
        List<Integer> restWeekdays = (requestedRestWeekdays == null && savedWeekdayHours != null)
                ? deriveRestWeekdaysFromWeekdayHours(savedWeekdayHours)
                : resolveAndValidateRestWeekdays(requestedRestWeekdays, null);
        Map<Integer, Double> weekdayHours = resolveAndValidateWeekdayHours(
                requestedWeekdayHours != null ? requestedWeekdayHours : savedWeekdayHours,
                null,
                null
        );

        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        requireWritable(course);

        Syllabus courseSyllabus = syllabusRepository.findByCourseId(course.getId()).orElse(null);
        if (course.getStatus() == CourseStatus.NO_SYLLABUS || courseSyllabus == null) {
            throw new ResourceNotFoundException("This course has no syllabus yet.", "NO_SYLLABUS");
        }
        if (course.getStatus() != CourseStatus.READY) {
            throw new ResourceNotReadyException("Course syllabus is not ready yet.", "SYLLABUS_NOT_READY");
        }

        if (studyPlanRepository.findByStudentIdAndCourseIdAndExamTypeIgnoreCase(userId, courseId, normExamType).isPresent()) {
            throw new DuplicateResourceException("You already have a study plan for this exam.", "ALREADY_JOINED");
        }

        Student student = studentRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found"));

        List<Topic> syllabusTopics = topicRepository.findBySyllabusId(courseSyllabus.getId());
        Set<Long> courseTopicIds = syllabusTopics.stream().map(Topic::getId).collect(Collectors.toSet());
        Map<Long, Double> quizScores = computeTopicQuizScores(userId, courseTopicIds);

        List<TopicPlanInput> topics = syllabusTopics.stream()
                .filter(t -> selectedTopicIds == null || selectedTopicIds.isEmpty() || selectedTopicIds.contains(t.getId()))
                .map(t -> {
                    Double score = quizScores.get(t.getId());
                    boolean isWeak = score != null && score < 60.0;
                    return TopicPlanInput.builder()
                            .ref(String.valueOf(t.getId()))
                            .chapterTitle(t.getChapterTitle())
                            .orderIndex(t.getOrderIndex())
                            .complexity(t.getComplexity() != null ? t.getComplexity() : "medium")
                            .isCore(t.getIsCore() != null ? t.getIsCore() : (t.getImportance() == null || t.getImportance() >= 3))
                            .customMinutes(t.getCustomMinutes())
                            .estimatedHours(t.getEstimatedHours() != null && t.getEstimatedHours() > 0 ? t.getEstimatedHours() : 0.17)
                            .importance(t.getImportance() != null && t.getImportance() > 0 ? t.getImportance() : 3)
                            .subtopics(extractSubtopicLabels(t.getContentExcerpt()))
                            .isWeakQuiz(isWeak)
                            .quizScore(score)
                            .build();
                })
                .collect(Collectors.toList());

        if (topics.isEmpty()) {
            throw new ResourceNotFoundException("This course has no syllabus chapters or topics yet. Please upload the syllabus first.", "NO_TOPICS");
        }

        String effMode = mode != null && !mode.isBlank() ? mode.toUpperCase() : "NORMAL";
        Double fallbackDailyHours = savedWeekdayHours != null
                ? com.studygenie.backend.service.settings.UserSettingsService.computeAverageDailyHours(savedWeekdayHours)
                : null;
        double effDailyHours = resolveAndValidateDailyHours(
                dailyHours, fallbackDailyHours, autoDailyTime, courseId, userId, examDate, effectiveToday, selectedTopicIds, restWeekdays, effMode
        );
        long daysBetween = java.time.temporal.ChronoUnit.DAYS.between(effectiveToday, examDate);
        int bufferDays = daysBetween <= 3 ? 0 : 3;

        // 1. Generate Plan first (validates & computes full schedule)
        LocalDate loadEnd = examDate.equals(effectiveToday) ? effectiveToday : examDate.minusDays(1);
        Map<String, Integer> existingLoad = computeExistingLoadByDate(userId, null, examDate, effectiveToday, loadEnd);
        GeneratePlanRequest request = GeneratePlanRequest.builder()
                .startDate(effectiveToday)
                .examDate(examDate)
                .topics(topics)
                .dailyHours(effDailyHours)
                .restWeekdays(restWeekdays)
                .weekdayHours(weekdayHours)
                .mode(effMode)
                .bufferDaysBeforeExam(bufferDays)
                .reviewRatio(0.2)
                .courseId(courseId)
                .courseType(course.getEffectiveCourseType().name())
                .existingLoadByDate(existingLoad)
                .practiceFiles(buildPracticeFilePlanInputs(course.getId()))
                .build();

        PlanResponseData data = studyPlanService.generatePlan(request, course.getId(), course.getName());

        // 2. Save StudyPlan with full configuration & summary metadata
        List<Long> persistedTopicIds = (selectedTopicIds != null && !selectedTopicIds.isEmpty())
                ? selectedTopicIds
                : syllabusTopics.stream().map(Topic::getId).collect(Collectors.toList());
        StudyPlan studyPlan = StudyPlan.builder()
                .student(student)
                .course(course)
                .examType(normExamType)
                .examDate(examDate)
                .mode(data.summary() != null && data.summary().mode() != null ? data.summary().mode() : effMode)
                .dailyHours(effDailyHours)
                .restWeekdays(formatRestWeekdays(restWeekdays))
                .weekdayHoursJson(weekdayHours != null ? writeJson(weekdayHours) : null)
                .selectedTopicIdsJson(writeJson(persistedTopicIds))
                .bufferDays(bufferDays)
                .studyDays(data.summary() != null ? data.summary().studyDays() : null)
                .capacityMinutes(data.summary() != null ? data.summary().capacityMinutes() : null)
                .feasible(data.summary() != null ? data.summary().feasible() : Boolean.TRUE)
                .warningsJson(writeJson(data.summary() != null ? data.summary().warnings() : List.of()))
                .skippedTopicsJson(writeJson(data.skippedTopics() != null ? data.skippedTopics() : List.of()))
                .build();
        studyPlan = studyPlanRepository.save(studyPlan);
        if (student.getEnrolledCourses() != null && !student.getEnrolledCourses().contains(course)) {
            student.getEnrolledCourses().add(course);
            studentRepository.save(student);
        }
        syncExamDate(student, course.getName(), examDate, normExamType);

        // 3. Persist PlanTasks with full task metadata
        savePlanTasks(studyPlan, data, Map.of());
        clearCoursesCache();

        return getPlan(courseId, userId, normExamType);
    }

    @Transactional
    public PlanResponseData regeneratePlan(Long courseId, Long userId, LocalDate examDate, Double dailyHours, String mode) {
        return regeneratePlan(courseId, userId, examDate, dailyHours, mode, null, null, null, null);
    }

    @Transactional
    public PlanResponseData regeneratePlan(Long courseId, Long userId, LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds) {
        return regeneratePlan(courseId, userId, examDate, dailyHours, mode, selectedTopicIds, null, null, null);
    }

    @Transactional
    public PlanResponseData regeneratePlan(Long courseId, Long userId, LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds, List<Integer> requestedRestWeekdays) {
        return regeneratePlan(courseId, userId, examDate, dailyHours, mode, selectedTopicIds, requestedRestWeekdays, null, null);
    }

    @Transactional
    public PlanResponseData regeneratePlan(Long courseId, Long userId, LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds, List<Integer> requestedRestWeekdays, Map<Integer, Double> requestedWeekdayHours) {
        return regeneratePlan(courseId, userId, examDate, dailyHours, mode, selectedTopicIds, requestedRestWeekdays, requestedWeekdayHours, null);
    }

    @Transactional
    public PlanResponseData regeneratePlan(Long courseId, Long userId, LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds, List<Integer> requestedRestWeekdays, Map<Integer, Double> requestedWeekdayHours, Boolean clearWeekdayHours) {
        return regeneratePlan(courseId, userId, examDate, dailyHours, mode, selectedTopicIds, requestedRestWeekdays, requestedWeekdayHours, clearWeekdayHours, false, null);
    }

    @Transactional
    public PlanResponseData regeneratePlan(Long courseId, Long userId, LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds, List<Integer> requestedRestWeekdays, Map<Integer, Double> requestedWeekdayHours, Boolean clearWeekdayHours, Boolean prioritizeHardTopics, LocalDate clientToday) {
        return regeneratePlan(courseId, userId, examDate, dailyHours, mode, selectedTopicIds, requestedRestWeekdays, requestedWeekdayHours, clearWeekdayHours, prioritizeHardTopics, clientToday, null);
    }

    @Transactional
    public PlanResponseData regeneratePlan(Long courseId, Long userId, LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds, List<Integer> requestedRestWeekdays, Map<Integer, Double> requestedWeekdayHours, Boolean clearWeekdayHours, Boolean prioritizeHardTopics, LocalDate clientToday, String examType) {
        return regeneratePlan(courseId, userId, examDate, dailyHours, mode, selectedTopicIds, requestedRestWeekdays, requestedWeekdayHours, clearWeekdayHours, prioritizeHardTopics, clientToday, examType, false);
    }

    @Transactional
    public PlanResponseData regeneratePlan(Long courseId, Long userId, LocalDate examDate, Double dailyHours, String mode, List<Long> selectedTopicIds, List<Integer> requestedRestWeekdays, Map<Integer, Double> requestedWeekdayHours, Boolean clearWeekdayHours, Boolean prioritizeHardTopics, LocalDate clientToday, String examType, Boolean autoDailyTime) {
        String normExamType = normalizeExamType(examType);
        LocalDate effectiveToday = resolveEffectiveToday(clientToday);
        if (examDate == null || examDate.isBefore(effectiveToday)) {
            throw new BadRequestException("Exam date cannot be in the past.");
        }

        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        requireWritable(course);

        Syllabus courseSyllabus = syllabusRepository.findByCourseId(course.getId()).orElse(null);
        if (course.getStatus() == CourseStatus.NO_SYLLABUS || courseSyllabus == null) {
            throw new ResourceNotFoundException("This course has no syllabus yet.", "NO_SYLLABUS");
        }
        if (course.getStatus() != CourseStatus.READY) {
            throw new ResourceNotReadyException("Course syllabus is not ready yet.", "SYLLABUS_NOT_READY");
        }

        Student student = studentRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found"));

        // Fetch existing StudyPlan for this exam type or create new one
        StudyPlan studyPlan = studyPlanRepository.findByStudentIdAndCourseIdAndExamTypeIgnoreCase(userId, courseId, normExamType)
                .orElseGet(() -> StudyPlan.builder()
                        .student(student)
                        .course(course)
                        .examType(normExamType)
                        .examDate(examDate)
                        .build());

        Map<Integer, Double> savedWeekdayHours = (requestedWeekdayHours == null
                && dailyHours == null
                && !Boolean.TRUE.equals(autoDailyTime)
                && !Boolean.TRUE.equals(clearWeekdayHours)
                && studyPlan.getWeekdayHoursJson() == null
                && userSettingsService != null)
                ? userSettingsService.getSavedWeekdayHours(userId).orElse(null)
                : null;
        List<Integer> restWeekdays = (requestedRestWeekdays == null && studyPlan.getRestWeekdays() == null && savedWeekdayHours != null)
                ? deriveRestWeekdaysFromWeekdayHours(savedWeekdayHours)
                : resolveAndValidateRestWeekdays(requestedRestWeekdays, studyPlan.getRestWeekdays());
        Map<Integer, Double> weekdayHours = resolveAndValidateWeekdayHours(
                requestedWeekdayHours != null ? requestedWeekdayHours : savedWeekdayHours,
                studyPlan.getWeekdayHoursJson(),
                clearWeekdayHours
        );
        String effMode = mode != null && !mode.isBlank() ? mode.toUpperCase() : (studyPlan.getMode() != null ? studyPlan.getMode() : "NORMAL");
        Double fallbackDailyHours = studyPlan.getDailyHours() != null
                ? studyPlan.getDailyHours()
                : (savedWeekdayHours != null
                        ? com.studygenie.backend.service.settings.UserSettingsService.computeAverageDailyHours(savedWeekdayHours)
                        : null);
        double effDailyHours = resolveAndValidateDailyHours(
                dailyHours, fallbackDailyHours, autoDailyTime, courseId, userId, examDate, effectiveToday,
                selectedTopicIds, restWeekdays, effMode
        );
        long regenDaysBetween = java.time.temporal.ChronoUnit.DAYS.between(effectiveToday, examDate);
        int bufferDays = regenDaysBetween <= 3 ? 0 : 3;

        LocalDate today = effectiveToday;

        // Preserve completed tasks and sum completed STUDY minutes per topic
        List<PlanTask> existingTasks = studyPlan.getId() != null
                ? planTaskRepository.findByStudyPlanId(studyPlan.getId())
                : List.of();
        List<PlanTask> completedTasks = existingTasks.stream()
                .filter(pt -> Boolean.TRUE.equals(pt.getIsCompleted()))
                .collect(Collectors.toList());
        List<PlanTask> incompleteTasks = existingTasks.stream()
                .filter(pt -> !Boolean.TRUE.equals(pt.getIsCompleted()))
                .collect(Collectors.toList());

        int completedTodayMinutes = completedTasks.stream()
                .filter(pt -> today.equals(pt.getScheduledDate())
                        || (pt.getCompletedAt() != null && today.equals(pt.getCompletedAt().toLocalDate())))
                .mapToInt(pt -> pt.getMinutes() != null && pt.getMinutes() > 0 ? pt.getMinutes() : 30)
                .sum();

        Map<Long, Integer> completedStudyMinsByTopic = new HashMap<>();
        for (PlanTask pt : completedTasks) {
            if (pt.getTopic() == null) continue;
            String tType = pt.getTaskType() != null ? pt.getTaskType() : "STUDY";
            if (!"REVIEW".equalsIgnoreCase(tType)) {
                int mins = (pt.getMinutes() != null && pt.getMinutes() > 0)
                        ? pt.getMinutes()
                        : (int) Math.round((pt.getTopic().getEstimatedHours() != null ? pt.getTopic().getEstimatedHours() : 1.0) * 60);
                completedStudyMinsByTopic.merge(pt.getTopic().getId(), mins, Integer::sum);
            }
        }

        List<Topic> syllabusTopics = topicRepository.findBySyllabusId(courseSyllabus.getId());
        Set<Long> courseTopicIds = syllabusTopics.stream().map(Topic::getId).collect(Collectors.toSet());
        Map<Long, Double> quizScores = computeTopicQuizScores(userId, courseTopicIds);

        List<Long> effectiveSelectedIds = (selectedTopicIds != null && !selectedTopicIds.isEmpty())
                ? selectedTopicIds
                : readLongList(studyPlan.getSelectedTopicIdsJson());
        List<Topic> filteredSyllabus = syllabusTopics.stream()
                .filter(t -> effectiveSelectedIds == null || effectiveSelectedIds.isEmpty() || effectiveSelectedIds.contains(t.getId()))
                .collect(Collectors.toList());
        List<Long> persistedSelectedIds = filteredSyllabus.stream().map(Topic::getId).collect(Collectors.toList());

        if (filteredSyllabus.isEmpty()) {
            throw new ResourceNotFoundException("This course has no syllabus chapters or topics yet. Please upload the syllabus first.", "NO_TOPICS");
        }

        // Subtract completed study time so regeneration reschedules only remaining work
        Set<Long> completedStudyTopicIds = new HashSet<>();
        List<TopicPlanInput> remainingTopics = new ArrayList<>();
        for (Topic t : filteredSyllabus) {
            int origMins = (int) Math.round((t.getEstimatedHours() != null && t.getEstimatedHours() > 0 ? t.getEstimatedHours() : 0.5) * 60);
            int doneMins = completedStudyMinsByTopic.getOrDefault(t.getId(), 0);
            int remMins = origMins - doneMins;
            if (remMins <= 0) {
                completedStudyTopicIds.add(t.getId());
                continue;
            }
            double remHours = Math.max(0.08, Math.round((remMins / 60.0) * 100.0) / 100.0);
            Double score = quizScores.get(t.getId());
            boolean isWeak = score != null && score < 60.0;
            remainingTopics.add(TopicPlanInput.builder()
                    .ref(String.valueOf(t.getId()))
                    .chapterTitle(t.getChapterTitle())
                    .orderIndex(t.getOrderIndex())
                    .complexity(t.getComplexity() != null ? t.getComplexity() : "medium")
                    .isCore(t.getIsCore() != null ? t.getIsCore() : (t.getImportance() == null || t.getImportance() >= 3))
                    .customMinutes(t.getCustomMinutes())
                    .estimatedHours(remHours)
                    .importance(t.getImportance() != null && t.getImportance() > 0 ? t.getImportance() : 3)
                    .subtopics(extractSubtopicLabels(t.getContentExcerpt()))
                    .isWeakQuiz(isWeak)
                    .quizScore(score)
                    .build());
        }

        // Keep incomplete REVIEW tasks for topics whose STUDY work is already completed
        List<PlanTask> retainedReviewTasks = new ArrayList<>();
        List<PlanTask> tasksToDelete = new ArrayList<>();
        for (PlanTask pt : incompleteTasks) {
            String tType = pt.getTaskType() != null ? pt.getTaskType() : "STUDY";
            if ("REVIEW".equalsIgnoreCase(tType)
                    && pt.getTopic() != null
                    && completedStudyTopicIds.contains(pt.getTopic().getId())) {
                retainedReviewTasks.add(pt);
            } else {
                tasksToDelete.add(pt);
            }
        }

        // Track already-awarded XP on unchecked tasks before deleting so regeneration cannot re-award XP
        Map<Long, Integer> xpAwardedCountByTopic = new HashMap<>();
        for (PlanTask pt : tasksToDelete) {
            if (Boolean.TRUE.equals(pt.getXpAwarded()) && pt.getTopic() != null) {
                xpAwardedCountByTopic.merge(pt.getTopic().getId(), 1, Integer::sum);
            }
        }

        if (!tasksToDelete.isEmpty()) {
            planTaskRepository.deleteAll(tasksToDelete);
        }

        studyPlan.setExamType(normExamType);
        studyPlan.setExamDate(examDate);
        studyPlan.setMode(effMode);
        studyPlan.setDailyHours(effDailyHours);
        studyPlan.setRestWeekdays(formatRestWeekdays(restWeekdays));
        studyPlan.setWeekdayHoursJson(weekdayHours != null ? writeJson(weekdayHours) : null);
        studyPlan.setSelectedTopicIdsJson(writeJson(persistedSelectedIds));
        studyPlan.setBufferDays(bufferDays);
        studyPlan.setArchived(false);

        if (remainingTopics.isEmpty()) {
            rescheduleRetainedReviews(retainedReviewTasks, List.of(), completedTasks, today, examDate, effDailyHours, restWeekdays, weekdayHours);
            studyPlan.setFeasible(true);
            studyPlan.setSkippedTopicsJson("[]");
            studyPlan.setWarningsJson("[]");
            studyPlan = studyPlanRepository.save(studyPlan);
            if (student.getEnrolledCourses() != null && !student.getEnrolledCourses().contains(course)) {
                student.getEnrolledCourses().add(course);
                studentRepository.save(student);
            }
            syncExamDate(student, course.getName(), examDate, normExamType);
            return getPlan(courseId, userId, normExamType);
        }

        Map<String, Integer> existingLoad = computeExistingLoadByDate(userId, studyPlan.getId(), examDate, effectiveToday, examDate.minusDays(1));
        GeneratePlanRequest request = GeneratePlanRequest.builder()
                .startDate(effectiveToday)
                .examDate(examDate)
                .topics(remainingTopics)
                .dailyHours(effDailyHours)
                .restWeekdays(restWeekdays)
                .weekdayHours(weekdayHours)
                .mode(effMode)
                .bufferDaysBeforeExam(bufferDays)
                .reviewRatio(0.2)
                .courseId(courseId)
                .completedTodayMinutes(completedTodayMinutes)
                .prioritizeHardTopics(Boolean.TRUE.equals(prioritizeHardTopics))
                .courseType(course.getEffectiveCourseType().name())
                .existingLoadByDate(existingLoad)
                .practiceFiles(buildPracticeFilePlanInputs(course.getId()))
                .build();

        PlanResponseData data = studyPlanService.generatePlan(request, course.getId(), course.getName());

        if (data.summary() != null) {
            if (data.summary().mode() != null) {
                studyPlan.setMode(data.summary().mode());
            }
            studyPlan.setStudyDays(data.summary().studyDays());
            studyPlan.setCapacityMinutes(data.summary().capacityMinutes());
            studyPlan.setFeasible(data.summary().feasible());
            studyPlan.setWarningsJson(writeJson(data.summary().warnings()));
        }
        studyPlan.setSkippedTopicsJson(writeJson(data.skippedTopics() != null ? data.skippedTopics() : List.of()));
        studyPlan = studyPlanRepository.save(studyPlan);

        if (student.getEnrolledCourses() != null && !student.getEnrolledCourses().contains(course)) {
            student.getEnrolledCourses().add(course);
            studentRepository.save(student);
        }
        syncExamDate(student, course.getName(), examDate, normExamType);

        List<PlanTask> savedTasks = savePlanTasks(studyPlan, data, xpAwardedCountByTopic);
        rescheduleRetainedReviews(retainedReviewTasks, savedTasks, completedTasks, today, examDate, effDailyHours, restWeekdays, weekdayHours);

        log.info("Successfully regenerated study plan ({}) for course '{}' (ID: {}) preserving {} completed tasks, {} review tasks, and adding {} remaining tasks",
                normExamType, course.getName(), course.getId(), completedTasks.size(), retainedReviewTasks.size(), savedTasks.size());

        return getPlan(courseId, userId, normExamType);
    }

    @Transactional
    public Task toggleTaskCompletion(Long courseId, Long taskId, Long userId, boolean completed) {
        PlanTask pt = planTaskRepository.findById(taskId)
                .orElseThrow(() -> new ResourceNotFoundException("Plan task not found"));

        if (pt.getStudyPlan() == null
                || pt.getStudyPlan().getStudent() == null
                || !pt.getStudyPlan().getStudent().getId().equals(userId)
                || pt.getStudyPlan().getCourse() == null
                || !pt.getStudyPlan().getCourse().getId().equals(courseId)) {
            throw new ForbiddenException("You do not have permission to update this study task.");
        }

        boolean alreadyAwarded = Boolean.TRUE.equals(pt.getXpAwarded());
        boolean grantXpNow = completed && !alreadyAwarded;

        pt.setIsCompleted(completed);
        pt.setCompletedAt(completed ? LocalDateTime.now() : null);
        if (grantXpNow) {
            pt.setXpAwarded(true);
            if (activityService != null) {
                activityService.recordActivity(
                        userId,
                        com.studygenie.backend.enums.ActionType.PLAN_TASK_COMPLETED,
                        userId + ":PLAN_TASK:" + taskId,
                        1,
                        null
                );
            } else {
                Student student = pt.getStudyPlan().getStudent();
                student.setGeniePoints(student.getGeniePoints() + 15);
                studentRepository.save(student);
            }
        } else if (completed && activityService != null) {
            activityService.recordActivity(
                    userId,
                    com.studygenie.backend.enums.ActionType.PLAN_TASK_COMPLETED,
                    userId + ":PLAN_TASK_TOUCH:" + taskId + ":" + java.util.UUID.randomUUID(),
                    0,
                    null
            );
        }
        pt = planTaskRepository.save(pt);

        // Keep Reading/Review Mode topic completion synced when a study plan task is checked off
        if (completed && pt.getTopic() != null && !studentTopicCompletionRepository.existsByStudentIdAndTopicId(userId, pt.getTopic().getId())) {
            try {
                StudentTopicCompletion completion = StudentTopicCompletion.builder()
                        .student(pt.getStudyPlan().getStudent())
                        .topic(pt.getTopic())
                        .courseId(courseId)
                        .xpAwarded(true)
                        .completedAt(LocalDateTime.now())
                        .build();
                studentTopicCompletionRepository.saveAndFlush(completion);
            } catch (DataIntegrityViolationException ignored) {}
        }

        return toTaskDto(pt, grantXpNow);
    }

    public record TopicCompletionResult(Long topicId, boolean completed, boolean xpGranted, long totalPoints, String scheduledReviewDate) {}

    @Transactional
    public TopicCompletionResult completeReadingTopic(Long courseId, Long topicId, Long userId, String rating) {
        Topic topic = topicRepository.findById(topicId)
                .orElseThrow(() -> new ResourceNotFoundException("Topic not found"));
        if (topic.getSyllabus() == null
                || topic.getSyllabus().getCourse() == null
                || !topic.getSyllabus().getCourse().getId().equals(courseId)) {
            throw new BadRequestException("Topic does not belong to the specified course");
        }

        Student student = studentRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found"));

        boolean xpGranted = false;
        if (!studentTopicCompletionRepository.existsByStudentIdAndTopicId(userId, topicId)) {
            try {
                StudentTopicCompletion completion = StudentTopicCompletion.builder()
                        .student(student)
                        .topic(topic)
                        .courseId(courseId)
                        .xpAwarded(true)
                        .completedAt(LocalDateTime.now())
                        .build();
                studentTopicCompletionRepository.saveAndFlush(completion);
                if (activityService != null) {
                    activityService.recordActivity(
                            userId,
                            com.studygenie.backend.enums.ActionType.TOPIC_COMPLETED,
                            userId + ":TOPIC:" + topicId,
                            1,
                            null
                    );
                } else {
                    student.setGeniePoints(student.getGeniePoints() + 15);
                    studentRepository.save(student);
                }
                xpGranted = true;
            } catch (DataIntegrityViolationException ex) {
                xpGranted = false;
            }
        }

        // Sync matching incomplete study-plan tasks across all non-archived plans for this course & optionally schedule follow-up review
        String scheduledReviewDate = null;
        List<StudyPlan> coursePlans = studyPlanRepository.findAllByStudentIdAndCourseIdOrderByExamDateAsc(userId, courseId);
        for (StudyPlan studyPlan : coursePlans) {
            if (Boolean.TRUE.equals(studyPlan.getArchived())) continue;
            List<PlanTask> planTasks = planTaskRepository.findByStudyPlanId(studyPlan.getId());
            LocalDateTime now = LocalDateTime.now();
            for (PlanTask pt : planTasks) {
                if (pt.getTopic() != null && pt.getTopic().getId().equals(topicId) && !Boolean.TRUE.equals(pt.getIsCompleted())) {
                    pt.setIsCompleted(true);
                    pt.setCompletedAt(now);
                    pt.setXpAwarded(true);
                    planTaskRepository.save(pt);
                }
            }

            String normRating = rating != null ? rating.trim().toUpperCase() : "GOT_IT";
            if (("REVIEW_AGAIN".equals(normRating) || "HARD".equals(normRating))
                    && studyPlan.getExamDate() != null
                    && studyPlan.getExamDate().isAfter(LocalDate.now())) {
                Set<Integer> restDays = new HashSet<>(parseRestWeekdays(studyPlan.getRestWeekdays()));
                LocalDate today = LocalDate.now();
                LocalDate lastPossible = studyPlan.getExamDate().minusDays(1);
                int idealOffset = "HARD".equals(normRating) ? 1 : 2;
                LocalDate targetDate = today.plusDays(idealOffset);
                if (targetDate.isAfter(lastPossible)) {
                    targetDate = lastPossible;
                }

                // Find nearest available study day within [today+1 .. lastPossible]
                LocalDate chosen = null;
                for (LocalDate d = targetDate; !d.isAfter(lastPossible); d = d.plusDays(1)) {
                    int pyWeekday = d.getDayOfWeek().getValue() - 1; // 0=Mon..6=Sun
                    if (!restDays.contains(pyWeekday)) {
                        chosen = d;
                        break;
                    }
                }
                if (chosen == null) {
                    for (LocalDate d = targetDate; d.isAfter(today); d = d.minusDays(1)) {
                        int pyWeekday = d.getDayOfWeek().getValue() - 1;
                        if (!restDays.contains(pyWeekday)) {
                            chosen = d;
                            break;
                        }
                    }
                }
                if (chosen == null) {
                    chosen = lastPossible.isAfter(today) ? lastPossible : today;
                }

                int reviewMins = "HARD".equals(normRating) ? 10 : 5;
                PlanTask followUp = PlanTask.builder()
                        .studyPlan(studyPlan)
                        .topic(topic)
                        .taskType("REVIEW")
                        .scheduledDate(chosen)
                        .minutes(reviewMins)
                        .description("Review " + topic.getChapterTitle() + " (" + ("HARD".equals(normRating) ? "Hard" : "Review again") + ")")
                        .isCompleted(false)
                        .xpAwarded(false)
                        .build();
                planTaskRepository.save(followUp);
                if (scheduledReviewDate == null) {
                    scheduledReviewDate = chosen.toString();
                }
            }
        }

        return new TopicCompletionResult(topicId, true, xpGranted, student.getGeniePoints(), scheduledReviewDate);
    }

    @Transactional(readOnly = true)
    public List<Long> getCompletedTopicIds(Long courseId, Long userId) {
        return studentTopicCompletionRepository.findCompletedTopicIdsByStudentIdAndCourseId(userId, courseId);
    }

    @Transactional
    public PlanResponseData migrateCompletedTasks(Long courseId, Long userId, List<String> completedKeys) {
        return migrateCompletedTasks(courseId, userId, completedKeys, null);
    }

    @Transactional
    public PlanResponseData migrateCompletedTasks(Long courseId, Long userId, List<String> completedKeys, String examType) {
        StudyPlan studyPlan = resolveStudyPlan(userId, courseId, examType)
                .orElseThrow(() -> new ResourceNotFoundException("You have not joined this course.", "NOT_JOINED"));

        if (completedKeys != null && !completedKeys.isEmpty()) {
            Set<String> keySet = new HashSet<>(completedKeys);
            List<PlanTask> tasks = planTaskRepository.findByStudyPlanId(studyPlan.getId());
            List<PlanTask> updated = new ArrayList<>();
            for (PlanTask pt : tasks) {
                if (Boolean.TRUE.equals(pt.getIsCompleted())) {
                    continue;
                }
                Topic topic = pt.getTopic();
                String topicIdStr = topic != null ? String.valueOf(topic.getId()) : "";
                String title = topic != null && topic.getChapterTitle() != null ? topic.getChapterTitle() : "";
                String dateStr = pt.getScheduledDate() != null ? pt.getScheduledDate().toString() : "";

                boolean matched = keySet.contains(String.valueOf(pt.getId()))
                        || (!topicIdStr.isEmpty() && keySet.contains(topicIdStr))
                        || (!title.isEmpty() && keySet.contains(title))
                        || keySet.stream().anyMatch(k ->
                                (!topicIdStr.isEmpty() && k.endsWith("-" + dateStr + "-" + topicIdStr))
                                        || (!title.isEmpty() && k.endsWith("-" + dateStr + "-" + title)));

                if (matched) {
                    pt.setIsCompleted(true);
                    pt.setCompletedAt(LocalDateTime.now());
                    pt.setXpAwarded(true);
                    updated.add(pt);
                }
            }
            if (!updated.isEmpty()) {
                planTaskRepository.saveAll(updated);
            }
        }

        return getPlan(courseId, userId, studyPlan.getExamType());
    }

    @Transactional
    public PlanResponseData rescheduleRemainingPlan(Long courseId, Long userId) {
        return rescheduleRemainingPlan(courseId, userId, null, null, null);
    }

    @Transactional
    public PlanResponseData rescheduleRemainingPlan(Long courseId, Long userId, LocalDate newExamDate, LocalDate clientToday) {
        return rescheduleRemainingPlan(courseId, userId, newExamDate, clientToday, null);
    }

    @Transactional
    public PlanResponseData rescheduleRemainingPlan(Long courseId, Long userId, LocalDate newExamDate, LocalDate clientToday, String examType) {
        StudyPlan studyPlan = resolveStudyPlan(userId, courseId, examType)
                .orElseThrow(() -> new ResourceNotFoundException("You have not joined this course.", "NOT_JOINED"));

        LocalDate effectiveToday = clientToday != null ? clientToday : LocalDate.now();
        LocalDate targetExamDate = newExamDate != null ? newExamDate : studyPlan.getExamDate();

        if (targetExamDate == null || !targetExamDate.isAfter(effectiveToday)) {
            throw new BadRequestException("Exam date must be in the future to reschedule. Please update your exam date first.");
        }

        List<Long> storedTopicIds = readLongList(studyPlan.getSelectedTopicIdsJson());

        return regeneratePlan(
                courseId,
                userId,
                targetExamDate,
                studyPlan.getDailyHours(),
                studyPlan.getMode(),
                storedTopicIds.isEmpty() ? null : storedTopicIds,
                parseRestWeekdays(studyPlan.getRestWeekdays()),
                readWeekdayHours(studyPlan.getWeekdayHoursJson()),
                false,
                false,
                effectiveToday,
                studyPlan.getExamType()
        );
    }

    @Transactional
    public PlanResponseData archivePlan(Long courseId, Long userId) {
        return archivePlan(courseId, userId, null);
    }

    @Transactional
    public PlanResponseData archivePlan(Long courseId, Long userId, String examType) {
        StudyPlan studyPlan = resolveStudyPlan(userId, courseId, examType)
                .orElseThrow(() -> new ResourceNotFoundException("You have not joined this course.", "NOT_JOINED"));
        studyPlan.setArchived(true);
        studyPlanRepository.save(studyPlan);
        return toPlanResponseData(studyPlan);
    }

    @Transactional(readOnly = true)
    public List<PlanResponseData> getPlans(Long courseId, Long userId) {
        return studyPlanRepository.findAllByStudentIdAndCourseIdOrderByExamDateAsc(userId, courseId)
                .stream()
                .map(this::toPlanResponseData)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public PlanResponseData getPlan(Long courseId, Long userId) {
        return getPlan(courseId, userId, null);
    }

    @Transactional(readOnly = true)
    public PlanResponseData getPlan(Long courseId, Long userId, String examType) {
        Course course = courseRepository.findById(courseId)
                .filter(c -> c.getDeletedAt() == null)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found", "COURSE_NOT_FOUND"));

        Optional<StudyPlan> planOpt = resolveStudyPlan(userId, courseId, examType);
        if (planOpt.isPresent()) {
            return toPlanResponseData(planOpt.get());
        }

        boolean isOwner = course.getOwnerId() != null && course.getOwnerId().equals(userId);
        if (course.getStatus() == CourseStatus.DRAFT && !isOwner) {
            throw new ForbiddenException("You are not a member of this course.");
        }
        boolean isMember = isOwner
                || studentRepository.countEnrollmentByCourseIdAndStudentId(courseId, userId) > 0
                || syllabusRepository.findByCourseId(courseId)
                        .map(s -> s.getUploadedBy() != null && userId.equals(s.getUploadedBy().getId()))
                        .orElse(false);

        if (!isMember) {
            throw new ForbiddenException("You are not a member of this course.");
        }

        return emptyPlanResponseData(course, examType);
    }

    private PlanResponseData emptyPlanResponseData(Course course, String examType) {
        CourseType cType = (course != null) ? course.getEffectiveCourseType() : CourseType.THEORY;
        PlanSummary emptySummary = new PlanSummary(
                "NORMAL",
                0,
                0,
                0,
                0,
                0,
                true,
                List.of(),
                false,
                cType.name(),
                0,
                null,
                0
        );
        String normalizedExam = (examType != null && !examType.isBlank()) ? normalizeExamType(examType) : null;
        return new PlanResponseData(
                List.of(),
                List.of(),
                emptySummary,
                null,
                null,
                List.of(),
                Map.of(),
                null,
                normalizedExam,
                List.of()
        );
    }

    private java.util.Optional<StudyPlan> resolveStudyPlan(Long userId, Long courseId, String examType) {
        if (examType != null && !examType.isBlank()) {
            return studyPlanRepository.findByStudentIdAndCourseIdAndExamTypeIgnoreCase(userId, courseId, normalizeExamType(examType));
        }
        return studyPlanRepository.findFirstByStudentIdAndCourseIdOrderByExamDateAsc(userId, courseId);
    }

    private PlanResponseData toPlanResponseData(StudyPlan studyPlan) {

        List<PlanTaskRepository.PlanTaskSummary> planTasks = planTaskRepository.findPlanTaskSummariesByStudyPlanId(studyPlan.getId());

        List<Task> tasks = planTasks.stream()
                .map(this::toTaskDto)
                .collect(Collectors.toList());

        List<SkippedTopic> skippedTopics = readSkippedTopics(studyPlan.getSkippedTopicsJson());
        List<String> warnings = readStringList(studyPlan.getWarningsJson());
        String mode = (studyPlan.getMode() != null && !studyPlan.getMode().isBlank()) ? studyPlan.getMode() : "NORMAL";
        int studyDays = (studyPlan.getStudyDays() != null && studyPlan.getStudyDays() > 0)
                ? studyPlan.getStudyDays()
                : (int) tasks.stream().map(Task::date).distinct().count();
        int plannedMinutes = tasks.stream().mapToInt(Task::minutes).sum();
        int capacityMinutes = (studyPlan.getCapacityMinutes() != null && studyPlan.getCapacityMinutes() > 0)
                ? studyPlan.getCapacityMinutes()
                : (int) Math.round(studyDays * (studyPlan.getDailyHours() != null ? studyPlan.getDailyHours() : 2.0) * 60);
        int plannedTopics = (int) tasks.stream()
                .filter(t -> !"REVIEW".equalsIgnoreCase(t.taskType()))
                .map(Task::topicRef)
                .distinct()
                .count();
        if (plannedTopics == 0 && !tasks.isEmpty()) {
            plannedTopics = (int) tasks.stream().map(Task::topicRef).distinct().count();
        }
        boolean feasible = studyPlan.getFeasible() != null ? studyPlan.getFeasible() : skippedTopics.isEmpty();

        CourseType cType = studyPlan.getCourse() != null ? studyPlan.getCourse().getEffectiveCourseType() : CourseType.THEORY;
        List<PracticeAttempt> attempts = (studyPlan.getStudent() != null && studyPlan.getCourse() != null)
                ? practiceAttemptRepository.findByStudentIdAndCourseIdOrderByLoggedAtDesc(studyPlan.getStudent().getId(), studyPlan.getCourse().getId())
                : List.of();
        int practiceTotalAttempts = attempts.size();
        Double practiceAccuracyPct = attempts.isEmpty()
                ? null
                : Math.round((attempts.stream().mapToDouble(PracticeAttempt::getScorePct).average().orElse(0.0)) * 10.0) / 10.0;
        int masteredTopicsCount = (int) attempts.stream()
                .filter(a -> a.getTopicId() != null && a.getScorePct() != null && a.getScorePct() > 85.0)
                .map(PracticeAttempt::getTopicId)
                .distinct()
                .count();

        PlanSummary summary = new PlanSummary(
                mode,
                studyDays,
                capacityMinutes,
                plannedMinutes,
                plannedTopics,
                skippedTopics.size(),
                feasible,
                warnings,
                Boolean.TRUE.equals(studyPlan.getArchived()),
                cType.name(),
                practiceTotalAttempts,
                practiceAccuracyPct,
                masteredTopicsCount
        );
        String normExamType = normalizeExamType(studyPlan.getExamType());
        List<Long> selectedTopicIds = readLongList(studyPlan.getSelectedTopicIdsJson());
        return new PlanResponseData(
                tasks,
                skippedTopics,
                summary,
                studyPlan.getExamDate(),
                studyPlan.getDailyHours(),
                parseRestWeekdays(studyPlan.getRestWeekdays()),
                readWeekdayHours(studyPlan.getWeekdayHoursJson()),
                studyPlan.getId(),
                normExamType,
                selectedTopicIds
        );
    }

    private Task toTaskDto(PlanTaskRepository.PlanTaskSummary pt) {
        Long topicId = pt.getTopicId();
        String taskType = (pt.getTaskType() != null && !pt.getTaskType().isBlank())
                ? pt.getTaskType()
                : "STUDY";
        String title = "CHEAT_SHEET_REVIEW".equalsIgnoreCase(taskType)
                ? "Review cheat sheets"
                : (pt.getTopicChapterTitle() != null)
                        ? pt.getTopicChapterTitle()
                        : "Topic " + (topicId != null ? topicId : "1");
        int minutes = (pt.getMinutes() != null && pt.getMinutes() > 0)
                ? pt.getMinutes()
                : (int) Math.round(((pt.getTopicEstimatedHours() != null && pt.getTopicEstimatedHours() > 0)
                        ? pt.getTopicEstimatedHours()
                        : 2.0) * 60);
        String description = (pt.getDescription() != null && !pt.getDescription().isBlank())
                ? pt.getDescription()
                : ("CHEAT_SHEET_REVIEW".equalsIgnoreCase(taskType)
                        ? "Review cheat sheets"
                        : "REVIEW".equalsIgnoreCase(taskType)
                                ? "Active Recall & Practice Quiz: " + title
                                : "Study " + title);
        List<String> subtopics = readStringList(pt.getSubtopicsJson());
        return new Task(
                pt.getId(),
                pt.getScheduledDate(),
                String.valueOf(topicId != null ? topicId : 1),
                title,
                taskType,
                minutes,
                description,
                subtopics,
                Boolean.TRUE.equals(pt.getIsCompleted()),
                pt.getCompletedAt(),
                Boolean.TRUE.equals(pt.getXpAwarded()),
                pt.getPracticeScorePct(),
                pt.getPracticeFileId(),
                pt.getPracticeFileName(),
                pt.getQuestionStart(),
                pt.getQuestionEnd()
        );
    }

    private Task toTaskDto(PlanTask pt, boolean xpFlag) {
        Topic topic = pt.getTopic();
        String taskType = (pt.getTaskType() != null && !pt.getTaskType().isBlank())
                ? pt.getTaskType()
                : "STUDY";
        String title = "CHEAT_SHEET_REVIEW".equalsIgnoreCase(taskType)
                ? "Review cheat sheets"
                : (topic != null && topic.getChapterTitle() != null)
                        ? topic.getChapterTitle()
                        : "Topic " + (topic != null ? topic.getId() : "1");
        int minutes = (pt.getMinutes() != null && pt.getMinutes() > 0)
                ? pt.getMinutes()
                : (int) Math.round(((topic != null && topic.getEstimatedHours() != null && topic.getEstimatedHours() > 0)
                        ? topic.getEstimatedHours()
                        : 2.0) * 60);
        String description = (pt.getDescription() != null && !pt.getDescription().isBlank())
                ? pt.getDescription()
                : ("CHEAT_SHEET_REVIEW".equalsIgnoreCase(taskType)
                        ? "Review cheat sheets"
                        : "REVIEW".equalsIgnoreCase(taskType)
                                ? "Active Recall & Practice Quiz: " + title
                                : "Study " + title);
        List<String> subtopics = readStringList(pt.getSubtopicsJson());
        return new Task(
                pt.getId(),
                pt.getScheduledDate(),
                String.valueOf(topic != null ? topic.getId() : 1),
                title,
                taskType,
                minutes,
                description,
                subtopics,
                Boolean.TRUE.equals(pt.getIsCompleted()),
                pt.getCompletedAt(),
                xpFlag,
                pt.getPracticeScorePct(),
                pt.getPracticeFileId(),
                pt.getPracticeFileName(),
                pt.getQuestionStart(),
                pt.getQuestionEnd()
        );
    }

    private Map<Long, Double> computeTopicQuizScores(Long userId, Set<Long> courseTopicIds) {
        Map<Long, Double> scores = new HashMap<>();
        if (userId == null || courseTopicIds == null || courseTopicIds.isEmpty()) {
            return scores;
        }
        try {
            List<QuizAttempt> attempts = quizAttemptRepository.findByStudentId(userId);
            Map<Long, int[]> countsByTopic = new HashMap<>();
            for (QuizAttempt qa : attempts) {
                if (qa.getQuestion() == null || qa.getQuestion().getTopic() == null) continue;
                Long tId = qa.getQuestion().getTopic().getId();
                if (tId == null || !courseTopicIds.contains(tId)) continue;
                int[] counts = countsByTopic.computeIfAbsent(tId, k -> new int[2]);
                counts[0] += 1;
                if (Boolean.TRUE.equals(qa.getIsCorrect())) {
                    counts[1] += 1;
                }
            }
            for (Map.Entry<Long, int[]> entry : countsByTopic.entrySet()) {
                int total = entry.getValue()[0];
                int correct = entry.getValue()[1];
                if (total > 0) {
                    scores.put(entry.getKey(), (correct * 100.0) / total);
                }
            }
        } catch (Exception e) {
            log.debug("Could not compute quiz scores for student {}: {}", userId, e.getMessage());
        }
        return scores;
    }

    private Map<Integer, Double> resolveAndValidateWeekdayHours(Map<Integer, Double> requested, String persistedJson, Boolean clearWeekdayHours) {
        if (Boolean.TRUE.equals(clearWeekdayHours) || (requested != null && requested.isEmpty())) {
            return null;
        }
        Map<Integer, Double> resolved = requested != null ? requested : readWeekdayHours(persistedJson);
        if (resolved == null || resolved.isEmpty()) {
            return null;
        }
        Map<Integer, Double> validated = new HashMap<>();
        for (Map.Entry<Integer, Double> entry : resolved.entrySet()) {
            Integer day = entry.getKey();
            Double hrs = entry.getValue();
            if (day == null || day < 0 || day > 6) {
                throw new BadRequestException("Weekday hours keys must be between 0 (Monday) and 6 (Sunday).");
            }
            if (hrs == null || hrs < 0.0 || hrs > 8.0 || (hrs > 0.0 && hrs < 0.25)) {
                throw new BadRequestException("Weekday hours must be 0 (rest) or between 15 minutes (0.25h) and 8 hours (8.0h).");
            }
            validated.put(day, hrs);
        }
        return validated;
    }

    private List<Integer> deriveRestWeekdaysFromWeekdayHours(Map<Integer, Double> weekdayHours) {
        List<Integer> rest = new ArrayList<>();
        for (int day = 0; day < 7; day++) {
            Double hrs = weekdayHours.get(day);
            if (hrs == null || hrs <= 0.0) {
                rest.add(day);
            }
        }
        return rest.size() < 7 ? rest : List.of(4);
    }

    private Map<Integer, Double> readWeekdayHours(String json) {
        if (json == null || json.isBlank()) return null;
        try {
            return objectMapper.readValue(json, new TypeReference<Map<Integer, Double>>() {});
        } catch (Exception e) {
            return null;
        }
    }

    private List<PlanTask> savePlanTasks(StudyPlan studyPlan, PlanResponseData data, Map<Long, Integer> priorXpCountByTopic) {
        List<PlanTask> planTasks = new ArrayList<>();
        Map<Long, Integer> remainingXpTransfers = priorXpCountByTopic != null ? new HashMap<>(priorXpCountByTopic) : new HashMap<>();
        if (data.tasks() != null) {
            for (Task task : data.tasks()) {
                try {
                    Long topicId = Long.valueOf(task.topicRef());
                    Topic topic = topicRepository.findById(topicId).orElse(null);
                    if (topic == null) {
                        log.warn("Topic with ID {} not found. Skipping task.", topicId);
                        continue;
                    }
                    int priorXpCount = remainingXpTransfers.getOrDefault(topicId, 0);
                    boolean carryXpAwarded = priorXpCount > 0;
                    if (carryXpAwarded) {
                        remainingXpTransfers.put(topicId, priorXpCount - 1);
                    }
                    PlanTask planTask = PlanTask.builder()
                            .studyPlan(studyPlan)
                            .topic(topic)
                            .scheduledDate(task.date())
                            .isCompleted(false)
                            .xpAwarded(carryXpAwarded)
                            .taskType(task.taskType() != null && !task.taskType().isBlank() ? task.taskType() : "STUDY")
                            .minutes(task.minutes() > 0 ? task.minutes() : 30)
                            .description(task.description())
                            .subtopicsJson(writeJson(task.subtopics() != null ? task.subtopics() : List.of()))
                            .practiceFileId(task.practiceFileId())
                            .practiceFileName(task.practiceFileName())
                            .questionStart(task.questionStart())
                            .questionEnd(task.questionEnd())
                            .build();
                    planTasks.add(planTask);
                } catch (NumberFormatException e) {
                    log.warn("Invalid topic ref: {}. Skipping task.", task.topicRef());
                }
            }
            if (!planTasks.isEmpty()) {
                planTasks = planTaskRepository.saveAll(planTasks);
            }
        }
        return planTasks;
    }

    private void rescheduleRetainedReviews(
            List<PlanTask> retainedReviewTasks,
            List<PlanTask> newlySavedTasks,
            List<PlanTask> completedTasks,
            LocalDate today,
            LocalDate examDate,
            double dailyHours,
            List<Integer> restWeekdays,
            Map<Integer, Double> weekdayHours) {
        if (retainedReviewTasks == null || retainedReviewTasks.isEmpty()) {
            return;
        }
        List<LocalDate> validDates = new ArrayList<>();
        Map<LocalDate, Integer> capByDate = new HashMap<>();
        LocalDate end = examDate.minusDays(1);
        for (LocalDate d = today; !d.isAfter(end); d = d.plusDays(1)) {
            int pyWeekday = d.getDayOfWeek().getValue() - 1;
            double hrs = weekdayHours != null ? weekdayHours.getOrDefault(pyWeekday, dailyHours) : dailyHours;
            boolean isRest = (restWeekdays != null && restWeekdays.contains(pyWeekday)) || hrs <= 0.0;
            if (!isRest) {
                validDates.add(d);
                int cap = (int) Math.ceil((Math.max(0.25, hrs) * 60.0) / 5.0) * 5;
                capByDate.put(d, cap);
            }
        }
        if (validDates.isEmpty()) {
            LocalDate fallbackDate = !end.isBefore(today) ? end : today;
            validDates.add(fallbackDate);
            capByDate.put(fallbackDate, (int) Math.ceil((Math.max(0.25, dailyHours) * 60.0) / 5.0) * 5);
        }

        Set<LocalDate> validDateSet = new HashSet<>(validDates);
        Map<LocalDate, Integer> usedByDate = new HashMap<>();
        for (PlanTask pt : completedTasks) {
            LocalDate d = pt.getScheduledDate();
            if (pt.getCompletedAt() != null && today.equals(pt.getCompletedAt().toLocalDate())) {
                d = today;
            }
            if (d != null && !d.isBefore(today)) {
                int mins = pt.getMinutes() != null && pt.getMinutes() > 0 ? pt.getMinutes() : 30;
                usedByDate.merge(d, mins, Integer::sum);
            }
        }
        for (PlanTask pt : newlySavedTasks) {
            if (pt.getScheduledDate() != null) {
                int mins = pt.getMinutes() != null && pt.getMinutes() > 0 ? pt.getMinutes() : 30;
                usedByDate.merge(pt.getScheduledDate(), mins, Integer::sum);
            }
        }

        for (PlanTask rev : retainedReviewTasks) {
            int revMins = rev.getMinutes() != null && rev.getMinutes() > 0 ? rev.getMinutes() : 15;
            LocalDate cur = rev.getScheduledDate();
            boolean curValid = cur != null
                    && !cur.isBefore(today)
                    && cur.isBefore(examDate)
                    && validDateSet.contains(cur)
                    && (usedByDate.getOrDefault(cur, 0) + revMins <= capByDate.getOrDefault(cur, Integer.MAX_VALUE));
            if (curValid) {
                usedByDate.merge(cur, revMins, Integer::sum);
                continue;
            }
            LocalDate chosen = null;
            for (LocalDate candidate : validDates) {
                if (usedByDate.getOrDefault(candidate, 0) + revMins <= capByDate.getOrDefault(candidate, 0)) {
                    chosen = candidate;
                    break;
                }
            }
            if (chosen == null) {
                int bestRemaining = Integer.MIN_VALUE;
                for (LocalDate candidate : validDates) {
                    int rem = capByDate.getOrDefault(candidate, 0) - usedByDate.getOrDefault(candidate, 0);
                    if (rem > bestRemaining) {
                        bestRemaining = rem;
                        chosen = candidate;
                    }
                }
            }
            if (chosen != null) {
                rev.setScheduledDate(chosen);
                usedByDate.merge(chosen, revMins, Integer::sum);
            }
        }
        planTaskRepository.saveAll(retainedReviewTasks);
    }

    private List<Integer> resolveAndValidateRestWeekdays(List<Integer> requested, String persistedCsv) {
        List<Integer> resolved;
        if (requested != null) {
            resolved = requested;
        } else if (persistedCsv != null) {
            resolved = parseRestWeekdays(persistedCsv);
        } else {
            resolved = List.of(4); // Default Friday (Python weekday 4)
        }
        List<Integer> normalized = new ArrayList<>();
        for (Integer day : resolved) {
            if (day == null || day < 0 || day > 6) {
                throw new BadRequestException("Rest weekdays must be between 0 (Monday) and 6 (Sunday).");
            }
            if (!normalized.contains(day)) {
                normalized.add(day);
            }
        }
        return normalized;
    }

    private String formatRestWeekdays(List<Integer> days) {
        if (days == null || days.isEmpty()) {
            return "";
        }
        return days.stream().map(String::valueOf).collect(Collectors.joining(","));
    }

    private List<Integer> parseRestWeekdays(String csv) {
        if (csv == null || csv.isBlank()) {
            return List.of();
        }
        List<Integer> list = new ArrayList<>();
        for (String part : csv.split(",")) {
            String trimmed = part.trim();
            if (!trimmed.isEmpty()) {
                try {
                    int val = Integer.parseInt(trimmed);
                    if (val >= 0 && val <= 6 && !list.contains(val)) {
                        list.add(val);
                    }
                } catch (NumberFormatException ignored) {}
            }
        }
        return list;
    }

    private List<String> extractSubtopicLabels(String contentExcerpt) {
        if (contentExcerpt == null || contentExcerpt.isBlank()) {
            return List.of();
        }
        List<String> labels = new ArrayList<>();
        for (String block : contentExcerpt.split("\\R\\R+")) {
            String line = block.trim();
            if (!line.isEmpty()) {
                int colonIdx = line.indexOf(':');
                String label = colonIdx > 0 ? line.substring(0, colonIdx).trim() : line;
                if (!label.isEmpty()) {
                    labels.add(label.length() > 100 ? label.substring(0, 100) : label);
                }
            }
            if (labels.size() >= 6) break;
        }
        return labels;
    }

    private String writeJson(Object value) {
        if (value == null) return "[]";
        try {
            return objectMapper.writeValueAsString(value);
        } catch (Exception e) {
            return "[]";
        }
    }

    private List<String> readStringList(String json) {
        if (json == null || json.isBlank()) return List.of();
        try {
            return objectMapper.readValue(json, new TypeReference<List<String>>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    private List<SkippedTopic> readSkippedTopics(String json) {
        if (json == null || json.isBlank()) return List.of();
        try {
            return objectMapper.readValue(json, new TypeReference<List<SkippedTopic>>() {});
        } catch (Exception e) {
            return List.of();
        }
    }
    private List<Long> readLongList(String json) {
        if (json == null || json.isBlank()) return List.of();
        try {
            return objectMapper.readValue(json, new TypeReference<List<Long>>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    private String normalizeExamType(String raw) {
        if (raw == null || raw.isBlank()) return "FINAL";
        String upper = raw.trim().toUpperCase();
        if (upper.startsWith("FIRST")) return "FIRST";
        if (upper.startsWith("SECOND")) return "SECOND";
        if (upper.startsWith("MID")) return "MID";
        if (upper.startsWith("FINAL")) return "FINAL";
        throw new BadRequestException("Exam type must be First, Second, Mid, or Final.");
    }

    private String formatExamLabel(String normExamType) {
        return switch (normalizeExamType(normExamType)) {
            case "FIRST" -> "First";
            case "SECOND" -> "Second";
            case "MID" -> "Mid";
            default -> "Final";
        };
    }

    private void syncExamDate(Student student, String courseName, LocalDate examDate, String examType) {
        if (student == null || courseName == null || examDate == null) return;
        try {
            String normType = normalizeExamType(examType);
            String label = formatExamLabel(normType);
            List<Exam> studentExams = examRepository.findByStudentIdOrderByDateAsc(student.getId());
            Exam matching = studentExams.stream()
                    .filter(e -> e.getCourse() != null && e.getCourse().trim().equalsIgnoreCase(courseName.trim()))
                    .filter(e -> {
                        try {
                            return normalizeExamType(e.getType()).equals(normType);
                        } catch (Exception ex) {
                            return false;
                        }
                    })
                    .findFirst()
                    .orElse(null);

            Exam exam = matching != null ? matching : Exam.builder()
                    .student(student)
                    .uploaderName(student.getFullName() != null && !student.getFullName().isBlank() ? student.getFullName() : student.getEmail())
                    .course(courseName.trim())
                    .type(label)
                    .build();
            exam.setType(label);
            exam.setDate(examDate);
            examRepository.save(exam);
            log.info("Synchronized {} Exam date for student '{}' course '{}' to {}", label, student.getId(), courseName, examDate);
        } catch (Exception e) {
            log.warn("Non-fatal: could not sync Exam record for course {}: {}", courseName, e.getMessage());
        }
    }

    // ─── Practice Files (Problem Sheets & Past Exams) ─────────────────────────

    public record PracticeFileDto(
            Long id,
            Long courseId,
            String title,
            String fileType,
            String fileName,
            List<Long> linkedTopicIds,
            Integer questionCount,
            LocalDateTime uploadedAt
    ) {}

    private PracticeFileDto toPracticeFileDto(PracticeFile pf) {
        return new PracticeFileDto(
                pf.getId(),
                pf.getCourseId(),
                pf.getTitle(),
                pf.getFileType(),
                pf.getFileName(),
                readLongList(pf.getLinkedTopicIdsJson()),
                pf.getQuestionCount(),
                pf.getUploadedAt()
        );
    }

    private List<PracticeFilePlanInput> buildPracticeFilePlanInputs(Long courseId) {
        if (courseId == null) return List.of();
        return practiceFileRepository.findByCourseIdOrderByUploadedAtDesc(courseId).stream()
                .map(pf -> {
                    List<String> linked = readLongList(pf.getLinkedTopicIdsJson()).stream()
                            .map(String::valueOf)
                            .collect(Collectors.toList());
                    int qc = (pf.getQuestionCount() != null && pf.getQuestionCount() > 0)
                            ? pf.getQuestionCount()
                            : estimatePracticeQuestionCount(pf.getContent(), pf.getFileType());
                    return PracticeFilePlanInput.builder()
                            .id(pf.getId())
                            .title(pf.getTitle())
                            .fileName(pf.getFileName())
                            .fileType(pf.getFileType())
                            .questionCount(qc)
                            .linkedTopicIds(linked)
                            .build();
                })
                .collect(Collectors.toList());
    }

    private int estimatePracticeQuestionCount(byte[] bytes, String fileType) {
        if (bytes == null || bytes.length == 0) {
            return "PAST_EXAM".equalsIgnoreCase(fileType) ? 15 : 10;
        }
        String text = new String(bytes, java.nio.charset.StandardCharsets.ISO_8859_1);
        java.util.regex.Matcher qMatcher = java.util.regex.Pattern
                .compile("(?im)(?:^|[\\r\\n])\\s*(?:Q(?:uestion)?\\s*#?(\\d{1,3})[.):]?|(\\d{1,3})[.)])\\s+")
                .matcher(text);
        int maxQ = 0;
        int hits = 0;
        while (qMatcher.find()) {
            String g = qMatcher.group(1) != null ? qMatcher.group(1) : qMatcher.group(2);
            try {
                int num = Integer.parseInt(g);
                if (num >= 1 && num <= 200) {
                    maxQ = Math.max(maxQ, num);
                    hits++;
                }
            } catch (NumberFormatException ignored) {}
        }
        if (hits >= 2 && maxQ >= 2) {
            return maxQ;
        }
        java.util.regex.Matcher pageMatcher = java.util.regex.Pattern
                .compile("/Type\\s*/Page(?![sA-Za-z0-9])")
                .matcher(text);
        int pages = 0;
        while (pageMatcher.find()) {
            pages++;
        }
        if (pages > 0) {
            int perPage = "PAST_EXAM".equalsIgnoreCase(fileType) ? 4 : 3;
            return Math.max(5, Math.min(100, pages * perPage));
        }
        return "PAST_EXAM".equalsIgnoreCase(fileType) ? 15 : 10;
    }

    @Transactional(readOnly = true)
    public List<PracticeFileDto> getPracticeFiles(Long courseId) {
        return practiceFileRepository.findByCourseIdOrderByUploadedAtDesc(courseId).stream()
                .map(this::toPracticeFileDto)
                .collect(Collectors.toList());
    }

    @Transactional
    public PracticeFileDto uploadPracticeFile(
            Long courseId,
            Long userId,
            MultipartFile file,
            String title,
            String fileType,
            List<Long> linkedTopicIds,
            Integer questionCount) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        if (file == null || file.isEmpty()) {
            throw new BadRequestException("Practice file cannot be empty.");
        }
        String rawName = file.getOriginalFilename() != null ? file.getOriginalFilename().trim() : "practice.pdf";
        String normFileType = (fileType != null && fileType.trim().toUpperCase().contains("EXAM"))
                ? "PAST_EXAM"
                : "PROBLEM_SHEET";
        String cleanTitle = (title != null && !title.isBlank())
                ? title.trim()
                : rawName.replaceFirst("\\.[^.]+$", "");

        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (Exception e) {
            throw new BadRequestException("Could not read uploaded file bytes.");
        }

        int resolvedQuestionCount = (questionCount != null && questionCount > 0)
                ? questionCount
                : estimatePracticeQuestionCount(bytes, normFileType);

        PracticeFile entity = PracticeFile.builder()
                .courseId(course.getId())
                .studentId(userId)
                .title(cleanTitle)
                .fileType(normFileType)
                .fileName(rawName)
                .contentType(file.getContentType() != null ? file.getContentType() : "application/pdf")
                .content(bytes)
                .linkedTopicIdsJson(writeJson(linkedTopicIds != null ? linkedTopicIds : List.of()))
                .questionCount(resolvedQuestionCount)
                .uploadedAt(LocalDateTime.now())
                .build();
        entity = practiceFileRepository.save(entity);
        return toPracticeFileDto(entity);
    }

    @Transactional
    public PracticeFileDto updatePracticeFile(
            Long courseId,
            Long fileId,
            String title,
            String fileType,
            List<Long> linkedTopicIds) {
        PracticeFile pf = practiceFileRepository.findByIdAndCourseId(fileId, courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Practice file not found"));
        if (title != null && !title.isBlank()) {
            pf.setTitle(title.trim());
        }
        if (fileType != null && !fileType.isBlank()) {
            pf.setFileType(fileType.trim().toUpperCase().contains("EXAM") ? "PAST_EXAM" : "PROBLEM_SHEET");
        }
        if (linkedTopicIds != null) {
            pf.setLinkedTopicIdsJson(writeJson(linkedTopicIds));
        }
        pf = practiceFileRepository.save(pf);
        return toPracticeFileDto(pf);
    }

    @Transactional(readOnly = true)
    public PracticeFile getPracticeFileBlob(Long courseId, Long fileId) {
        return practiceFileRepository.findByIdAndCourseId(fileId, courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Practice file not found"));
    }

    @Transactional
    public void deletePracticeFile(Long courseId, Long fileId) {
        PracticeFile pf = practiceFileRepository.findByIdAndCourseId(fileId, courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Practice file not found"));
        practiceFileRepository.delete(pf);
    }

    // ─── Practice Result Logging & Adaptive Follow-Up ─────────────────────────

    public record PracticeLogResult(
            Task task,
            double scorePct,
            String outcome,
            String scheduledFollowUpDate,
            boolean xpGranted
    ) {}

    @Transactional
    public PracticeLogResult logPracticeAttempt(
            Long courseId,
            Long taskId,
            Long userId,
            int correctCount,
            int wrongCount,
            int skippedCount,
            LocalDate clientToday) {
        PlanTask pt = planTaskRepository.findById(taskId)
                .orElseThrow(() -> new ResourceNotFoundException("Plan task not found"));
        if (pt.getStudyPlan() == null
                || pt.getStudyPlan().getStudent() == null
                || !pt.getStudyPlan().getStudent().getId().equals(userId)
                || pt.getStudyPlan().getCourse() == null
                || !pt.getStudyPlan().getCourse().getId().equals(courseId)) {
            throw new ForbiddenException("You do not have permission to update this study task.");
        }

        int safeCorrect = Math.max(0, correctCount);
        int safeWrong = Math.max(0, wrongCount);
        int safeSkipped = Math.max(0, skippedCount);
        int total = safeCorrect + safeWrong + safeSkipped;
        double scorePct = total > 0 ? Math.round(((safeCorrect * 100.0) / total) * 10.0) / 10.0 : 0.0;

        boolean alreadyAwarded = Boolean.TRUE.equals(pt.getXpAwarded());
        boolean grantXpNow = !alreadyAwarded;
        pt.setIsCompleted(true);
        pt.setCompletedAt(LocalDateTime.now());
        pt.setPracticeScorePct(scorePct);
        if (grantXpNow) {
            pt.setXpAwarded(true);
            if (activityService != null) {
                activityService.recordActivity(
                        userId,
                        com.studygenie.backend.enums.ActionType.PRACTICE_LOGGED,
                        userId + ":PRACTICE_TASK:" + taskId,
                        1,
                        null
                );
            } else {
                Student student = pt.getStudyPlan().getStudent();
                student.setGeniePoints(student.getGeniePoints() + 15);
                studentRepository.save(student);
            }
        } else if (activityService != null) {
            activityService.recordActivity(
                    userId,
                    com.studygenie.backend.enums.ActionType.PRACTICE_LOGGED,
                    userId + ":PRACTICE_ATTEMPT:" + taskId + ":" + java.util.UUID.randomUUID(),
                    0,
                    null
            );
        }
        pt = planTaskRepository.save(pt);

        Long topicId = pt.getTopic() != null ? pt.getTopic().getId() : null;
        PracticeAttempt attempt = PracticeAttempt.builder()
                .studentId(userId)
                .courseId(courseId)
                .planTaskId(pt.getId())
                .topicId(topicId)
                .correctCount(safeCorrect)
                .wrongCount(safeWrong)
                .skippedCount(safeSkipped)
                .scorePct(scorePct)
                .loggedAt(LocalDateTime.now())
                .build();
        practiceAttemptRepository.save(attempt);

        String outcome;
        String scheduledFollowUpDate = null;
        StudyPlan studyPlan = pt.getStudyPlan();
        LocalDate effectiveToday = clientToday != null ? clientToday : LocalDate.now();

        if (scorePct > 85.0) {
            outcome = "MASTERED";
            if (pt.getTopic() != null && !studentTopicCompletionRepository.existsByStudentIdAndTopicId(userId, pt.getTopic().getId())) {
                try {
                    studentTopicCompletionRepository.saveAndFlush(StudentTopicCompletion.builder()
                            .student(pt.getStudyPlan().getStudent())
                            .topic(pt.getTopic())
                            .courseId(courseId)
                            .xpAwarded(true)
                            .completedAt(LocalDateTime.now())
                            .build());
                } catch (DataIntegrityViolationException ignored) {}
            }
        } else {
            outcome = scorePct < 60.0 ? "EXTRA_PRACTICE_SOON" : "REVIEW_IN_FEW_DAYS";
            if (studyPlan.getExamDate() != null && studyPlan.getExamDate().isAfter(effectiveToday) && pt.getTopic() != null) {
                Set<Integer> restDays = new HashSet<>(parseRestWeekdays(studyPlan.getRestWeekdays()));
                LocalDate lastPossible = studyPlan.getExamDate().minusDays(1);
                int idealOffset = scorePct < 60.0 ? 1 : 3;
                LocalDate targetDate = effectiveToday.plusDays(idealOffset);
                if (targetDate.isAfter(lastPossible)) {
                    targetDate = lastPossible;
                }
                LocalDate chosen = null;
                for (LocalDate d = targetDate; !d.isAfter(lastPossible); d = d.plusDays(1)) {
                    if (!restDays.contains(d.getDayOfWeek().getValue() - 1)) {
                        chosen = d;
                        break;
                    }
                }
                if (chosen == null) {
                    for (LocalDate d = targetDate; d.isAfter(effectiveToday); d = d.minusDays(1)) {
                        if (!restDays.contains(d.getDayOfWeek().getValue() - 1)) {
                            chosen = d;
                            break;
                        }
                    }
                }
                if (chosen != null && !chosen.isAfter(lastPossible)) {
                    String nextType = scorePct < 60.0 ? "REDO_MISTAKES" : "PRACTICE_SET";
                    int nextMins = scorePct < 60.0 ? 20 : 15;
                    String desc = (scorePct < 60.0
                            ? "Extra Practice (Redo Mistakes - " + scorePct + "%): "
                            : "Practice Review (" + scorePct + "%): ") + pt.getTopic().getChapterTitle();
                    PlanTask followUp = PlanTask.builder()
                            .studyPlan(studyPlan)
                            .topic(pt.getTopic())
                            .taskType(nextType)
                            .scheduledDate(chosen)
                            .minutes(nextMins)
                            .description(desc)
                            .isCompleted(false)
                            .xpAwarded(false)
                            .practiceFileId(pt.getPracticeFileId())
                            .practiceFileName(pt.getPracticeFileName())
                            .questionStart(pt.getQuestionStart())
                            .questionEnd(pt.getQuestionEnd())
                            .build();
                    planTaskRepository.save(followUp);
                    scheduledFollowUpDate = chosen.toString();
                }
            }
        }

        return new PracticeLogResult(toTaskDto(pt, grantXpNow), scorePct, outcome, scheduledFollowUpDate, grantXpNow);
    }
}