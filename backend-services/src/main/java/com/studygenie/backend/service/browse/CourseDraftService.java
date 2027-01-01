package com.studygenie.backend.service.browse;

import com.studygenie.backend.dto.browse.CourseDto;
import com.studygenie.backend.dto.syllabus.TopicDto;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.SyllabusParseJob.JobStatus;
import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.entity.enums.CourseType;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.exception.DuplicateResourceException;
import com.studygenie.backend.exception.ForbiddenException;
import com.studygenie.backend.exception.ResourceNotFoundException;
import com.studygenie.backend.exception.UnauthorizedException;
import com.studygenie.backend.repository.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.time.LocalDateTime;
import java.util.*;

@Service
public class CourseDraftService {

    private static final Logger log = LoggerFactory.getLogger(CourseDraftService.class);
    private static final long MAX_FILE_BYTES = 80L * 1024L * 1024L;

    private final CourseRepository courseRepository;
    private final CollegeRepository collegeRepository;
    private final StudentRepository studentRepository;
    private final SyllabusRepository syllabusRepository;
    private final TopicRepository topicRepository;
    private final SyllabusFileRepository syllabusFileRepository;
    private final SyllabusParseJobRepository jobRepository;
    private final CourseService courseService;
    private final CourseLifecycleService courseLifecycleService;
    private final CourseDraftAsyncRunner asyncRunner;

    @Value("${studygenie.course.draft-retention-days:7}")
    private int draftRetentionDays;

    public CourseDraftService(
            CourseRepository courseRepository,
            CollegeRepository collegeRepository,
            StudentRepository studentRepository,
            SyllabusRepository syllabusRepository,
            TopicRepository topicRepository,
            SyllabusFileRepository syllabusFileRepository,
            SyllabusParseJobRepository jobRepository,
            CourseService courseService,
            CourseLifecycleService courseLifecycleService,
            CourseDraftAsyncRunner asyncRunner) {
        this.courseRepository = courseRepository;
        this.collegeRepository = collegeRepository;
        this.studentRepository = studentRepository;
        this.syllabusRepository = syllabusRepository;
        this.topicRepository = topicRepository;
        this.syllabusFileRepository = syllabusFileRepository;
        this.jobRepository = jobRepository;
        this.courseService = courseService;
        this.courseLifecycleService = courseLifecycleService;
        this.asyncRunner = asyncRunner;
    }

    public record ParseJobDto(
            Long id,
            Long courseId,
            String fileName,
            String status,
            int progress,
            int topicCount,
            boolean fileStored,
            String suggestedCourseType,
            String errorMessage
    ) {}

    public record DraftCourseDto(
            Long id,
            String name,
            String code,
            Long collegeId,
            CourseType courseType,
            List<ParseJobDto> jobs,
            List<TopicDto> topics,
            LocalDateTime createdAt
    ) {}

    @Transactional(readOnly = true)
    public List<CourseDto> findSimilarCourses(Long userId, String rawQuery) {
        if (userId == null) throw new UnauthorizedException("Unauthorized");
        if (rawQuery == null || rawQuery.trim().length() < 2) return List.of();

        Student student = studentRepository.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("Unauthorized"));
        Long uniId = student.getUniversity() != null ? student.getUniversity().getId() : null;
        Long colId = resolveStudentCollegeId(student);
        if (uniId == null || colId == null) return List.of();

        String normQuery = normalizeName(rawQuery);
        if (normQuery.isEmpty()) return List.of();

        List<Course> active = courseRepository.findActiveByUniversityAndCollegeId(uniId, colId);
        record Scored(Course course, int score) {}
        List<Scored> matches = new ArrayList<>();

        for (Course c : active) {
            String normCourse = normalizeName(c.getName());
            if (normCourse.isEmpty()) continue;
            if (normCourse.equals(normQuery)) {
                matches.add(new Scored(c, 0));
            } else if (normCourse.contains(normQuery) || normQuery.contains(normCourse)) {
                matches.add(new Scored(c, 1));
            } else {
                int dist = levenshtein(normQuery, normCourse);
                int maxAllowed = Math.max(2, Math.min(normQuery.length(), normCourse.length()) / 3);
                if (dist <= maxAllowed) {
                    matches.add(new Scored(c, dist + 1));
                }
            }
        }

        matches.sort(Comparator.comparingInt(Scored::score));
        return matches.stream()
                .limit(3)
                .map(s -> courseLifecycleService != null
                        ? courseLifecycleService.toCourseDto(s.course())
                        : new CourseDto(s.course().getId(), s.course().getName(),
                        s.course().getCollege() != null ? s.course().getCollege().getId() : null,
                        s.course().getStatus(), s.course().getEffectiveCourseType()))
                .toList();
    }

    @Transactional(readOnly = true)
    public DraftCourseDto getCurrentDraft(Long userId) {
        if (userId == null) throw new UnauthorizedException("Unauthorized");
        List<Course> drafts = courseRepository.findByOwnerIdAndStatusOrderByCreatedAtDesc(userId, CourseStatus.DRAFT);
        Course draft = drafts.stream().filter(c -> !c.isDeleted()).findFirst().orElse(null);
        if (draft == null) return null;
        return toDraftDto(draft);
    }

    @Transactional
    public DraftCourseDto createOrUpdateDraft(Long userId, String rawName, String rawCode, CourseType courseType) {
        if (userId == null) throw new UnauthorizedException("Unauthorized");
        String trimmedName = rawName != null ? rawName.trim() : "";
        if (trimmedName.isEmpty() || trimmedName.length() > 150) {
            throw new BadRequestException("Course name must be between 1 and 150 characters");
        }
        String trimmedCode = (rawCode != null && !rawCode.isBlank()) ? rawCode.trim() : null;
        if (trimmedCode != null && trimmedCode.length() > 64) {
            throw new BadRequestException("Course code must not exceed 64 characters");
        }

        Student student = studentRepository.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("Unauthorized"));
        Long collegeId = resolveStudentCollegeId(student);
        if (collegeId == null) {
            throw new BadRequestException("Choose your college before creating a course", "PROFILE_INCOMPLETE");
        }
        College college = collegeRepository.findById(collegeId)
                .orElseThrow(() -> new BadRequestException("College not found", "PROFILE_INCOMPLETE"));

        ensureNoDuplicateActiveCourse(collegeId, trimmedName, null);

        Course draft = courseRepository.findByOwnerIdAndStatusOrderByCreatedAtDesc(userId, CourseStatus.DRAFT)
                .stream()
                .filter(c -> !c.isDeleted())
                .findFirst()
                .orElse(null);

        CourseType resolvedType = courseType != null ? courseType : CourseType.THEORY;
        if (draft == null) {
            draft = Course.builder()
                    .name(trimmedName)
                    .code(trimmedCode)
                    .college(college)
                    .status(CourseStatus.DRAFT)
                    .courseType(resolvedType)
                    .ownerId(userId)
                    .build();
        } else {
            draft.setName(trimmedName);
            draft.setCode(trimmedCode);
            draft.setCollege(college);
            if (courseType != null) {
                draft.setCourseType(resolvedType);
            }
        }
        draft = courseRepository.saveAndFlush(draft);
        return toDraftDto(draft);
    }

    @Transactional
    public ParseJobDto uploadDraftFile(Long courseId, Long userId, MultipartFile file) {
        Course draft = requireOwnedDraft(courseId, userId);
        if (file == null || file.isEmpty()) {
            throw new BadRequestException("Syllabus file is required and must not be empty");
        }
        if (file.getSize() > MAX_FILE_BYTES) {
            throw new BadRequestException("File exceeds maximum allowed size of 80 MB");
        }

        String originalName = (file.getOriginalFilename() != null && !file.getOriginalFilename().isBlank())
                ? file.getOriginalFilename().trim()
                : "syllabus.pdf";
        validateSupportedFile(originalName, file.getContentType());

        SyllabusParseJob existing = jobRepository.findFirstByCourseIdAndFileNameIgnoreCase(courseId, originalName).orElse(null);
        if (existing != null && existing.getStatus() == JobStatus.READY) {
            return toJobDto(existing);
        }

        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException e) {
            throw new BadRequestException("Failed to read uploaded file: " + e.getMessage());
        }

        String contentType = com.studygenie.backend.util.PptmSanitizer.inferContentType(originalName, file.getContentType());
        if (com.studygenie.backend.util.PptmSanitizer.isPptm(originalName)) {
            com.studygenie.backend.util.PptmSanitizer.SanitizedResult sanitized =
                    com.studygenie.backend.util.PptmSanitizer.sanitize(bytes, originalName);
            bytes = sanitized.bytes();
            originalName = sanitized.fileName();
            contentType = sanitized.contentType();
        }
        SyllabusFile sf = syllabusFileRepository.findByCourseIdAndFileNameIgnoreCase(courseId, originalName)
                .orElseGet(SyllabusFile::new);
        sf.setCourseId(courseId);
        sf.setFileName(originalName);
        sf.setContentType(contentType);
        sf.setContent(bytes);
        sf.setUploadedById(userId);
        sf.setUploadedAt(LocalDateTime.now());
        syllabusFileRepository.saveAndFlush(sf);

        SyllabusParseJob job = existing != null ? existing : new SyllabusParseJob();
        job.setCourseId(courseId);
        job.setUploaderId(userId);
        job.setFileName(originalName);
        job.setContentType(contentType);
        job.setFileSize((long) bytes.length);
        job.setStatus(JobStatus.QUEUED);
        job.setProgress(10);
        job.setTopicCount(0);
        job.setFileStored(true);
        job.setErrorMessage(null);
        job = jobRepository.saveAndFlush(job);

        final Long jobId = job.getId();
        final String draftName = draft.getName();
        final byte[] dispatchBytes = bytes;
        final String dispatchName = originalName;
        final String dispatchContentType = contentType;
        dispatchAfterCommit(() -> asyncRunner.processDraftFileAsync(
                jobId, courseId, draftName, dispatchBytes, dispatchName, dispatchContentType
        ));
        return toJobDto(job);
    }

    @Transactional(readOnly = true)
    public ParseJobDto getJobStatus(Long courseId, Long jobId, Long userId) {
        requireOwnedDraft(courseId, userId);
        SyllabusParseJob job = jobRepository.findById(jobId)
                .filter(j -> courseId.equals(j.getCourseId()))
                .orElseThrow(() -> new ResourceNotFoundException("Parse job not found"));
        return toJobDto(job);
    }

    @Transactional
    public ParseJobDto retryJob(Long courseId, Long jobId, Long userId) {
        Course draft = requireOwnedDraft(courseId, userId);
        SyllabusParseJob job = jobRepository.findById(jobId)
                .filter(j -> courseId.equals(j.getCourseId()))
                .orElseThrow(() -> new ResourceNotFoundException("Parse job not found"));

        SyllabusFile sf = syllabusFileRepository.findByCourseIdAndFileNameIgnoreCase(courseId, job.getFileName())
                .orElseThrow(() -> new ResourceNotFoundException("Stored file bytes not found for retry"));

        job.setStatus(JobStatus.QUEUED);
        job.setProgress(10);
        job.setErrorMessage(null);
        job = jobRepository.saveAndFlush(job);

        final Long savedJobId = job.getId();
        final String draftName = draft.getName();
        final byte[] storedBytes = sf.getContent();
        final String storedFileName = sf.getFileName();
        final String storedContentType = sf.getContentType() != null ? sf.getContentType() : "application/pdf";
        dispatchAfterCommit(() -> asyncRunner.processDraftFileAsync(
                savedJobId,
                courseId,
                draftName,
                storedBytes,
                storedFileName,
                storedContentType
        ));
        return toJobDto(job);
    }

    private void dispatchAfterCommit(Runnable task) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    task.run();
                }
            });
        } else {
            task.run();
        }
    }

    @Transactional
    public void deleteDraftFileAndJob(Long courseId, Long jobId, Long userId) {
        requireOwnedDraft(courseId, userId);
        SyllabusParseJob job = jobRepository.findById(jobId)
                .filter(j -> courseId.equals(j.getCourseId()))
                .orElseThrow(() -> new ResourceNotFoundException("Parse job not found"));
        syllabusFileRepository.findByCourseIdAndFileNameIgnoreCase(courseId, job.getFileName())
                .ifPresent(syllabusFileRepository::delete);
        jobRepository.delete(job);
    }

    @Transactional
    public TopicDto renameDraftTopic(Long courseId, Long topicId, Long userId, String newTitle) {
        Course draft = requireOwnedDraft(courseId, userId);
        String trimmed = newTitle != null ? newTitle.trim() : "";
        if (trimmed.isEmpty() || trimmed.length() > 200) {
            throw new BadRequestException("Topic title must be between 1 and 200 characters");
        }
        Topic topic = topicRepository.findById(topicId)
                .orElseThrow(() -> new ResourceNotFoundException("Topic not found"));
        if (topic.getSyllabus() == null || topic.getSyllabus().getCourse() == null
                || !draft.getId().equals(topic.getSyllabus().getCourse().getId())) {
            throw new BadRequestException("Topic does not belong to this draft course");
        }
        topic.setChapterTitle(trimmed);
        topic = topicRepository.save(topic);
        return toTopicDto(topic);
    }

    @Transactional
    public void deleteDraftTopic(Long courseId, Long topicId, Long userId) {
        Course draft = requireOwnedDraft(courseId, userId);
        Topic topic = topicRepository.findById(topicId)
                .orElseThrow(() -> new ResourceNotFoundException("Topic not found"));
        if (topic.getSyllabus() == null || topic.getSyllabus().getCourse() == null
                || !draft.getId().equals(topic.getSyllabus().getCourse().getId())) {
            throw new BadRequestException("Topic does not belong to this draft course");
        }
        courseService.deleteTopicCascade(topic);
    }

    @Transactional
    public CourseDto confirmDraft(Long courseId, Long userId, String nameOverride, String codeOverride, CourseType courseTypeOverride) {
        Course draft = requireOwnedDraft(courseId, userId);

        String finalName = (nameOverride != null && !nameOverride.isBlank()) ? nameOverride.trim() : draft.getName();
        if (finalName.length() > 150) {
            throw new BadRequestException("Course name must not exceed 150 characters");
        }
        Long collegeId = draft.getCollege() != null ? draft.getCollege().getId() : null;
        if (collegeId != null) {
            ensureNoDuplicateActiveCourse(collegeId, finalName, draft.getId());
        }

        Syllabus syl = syllabusRepository.findByCourseId(draft.getId()).orElse(null);
        List<Topic> topics = syl != null ? topicRepository.findBySyllabusId(syl.getId()) : List.of();
        if (topics.isEmpty()) {
            throw new BadRequestException("Upload and analyze at least one file before adding this course");
        }

        draft.setName(finalName);
        if (codeOverride != null) {
            String trimmedCode = codeOverride.trim();
            if (trimmedCode.length() > 64) {
                throw new BadRequestException("Course code must not exceed 64 characters");
            }
            draft.setCode(trimmedCode.isEmpty() ? null : trimmedCode);
        }
        if (courseTypeOverride != null) {
            draft.setCourseType(courseTypeOverride);
        }
        draft.setStatus(CourseStatus.READY);
        draft = courseRepository.saveAndFlush(draft);

        // Enroll creator once (idempotent)
        final Long confirmedId = draft.getId();
        Student student = studentRepository.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("Unauthorized"));
        if (student.getEnrolledCourses() != null
                && student.getEnrolledCourses().stream().noneMatch(c -> c != null && confirmedId.equals(c.getId()))) {
            student.getEnrolledCourses().add(draft);
            studentRepository.save(student);
        }
        if (courseLifecycleService != null) {
            courseLifecycleService.onCourseCreated(draft, userId);
        }
        courseService.clearCoursesCache();
        return courseLifecycleService != null
                ? courseLifecycleService.toCourseDto(draft)
                : new CourseDto(draft.getId(), draft.getName(), collegeId, draft.getStatus(), draft.getEffectiveCourseType());
    }

    @Transactional
    public void cancelDraft(Long courseId, Long userId) {
        Course draft = requireOwnedDraft(courseId, userId);
        deleteDraftCascade(draft);
    }

    @Scheduled(cron = "${studygenie.course.draft-cleanup-cron:0 0 3 * * *}")
    @Transactional
    public int cleanupExpiredDrafts() {
        int days = Math.max(1, draftRetentionDays);
        LocalDateTime cutoff = LocalDateTime.now().minusDays(days);
        List<Course> expired = courseRepository.findByStatusAndCreatedAtBefore(CourseStatus.DRAFT, cutoff);
        int count = 0;
        for (Course draft : expired) {
            deleteDraftCascade(draft);
            count++;
        }
        if (count > 0) {
            log.info("Cleaned up {} expired draft course(s) older than {} days", count, days);
        }
        return count;
    }

    private void deleteDraftCascade(Course draft) {
        Long courseId = draft.getId();
        jobRepository.deleteByCourseId(courseId);
        List<SyllabusFile> files = syllabusFileRepository.findByCourseId(courseId);
        if (files != null && !files.isEmpty()) {
            syllabusFileRepository.deleteAll(files);
        }
        syllabusRepository.findByCourseId(courseId).ifPresent(syl -> {
            List<Topic> topics = topicRepository.findBySyllabusId(syl.getId());
            for (Topic t : topics) {
                courseService.deleteTopicCascade(t);
            }
            syllabusRepository.delete(syl);
        });
        courseRepository.delete(draft);
    }

    private Course requireOwnedDraft(Long courseId, Long userId) {
        if (userId == null) throw new UnauthorizedException("Unauthorized");
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Draft course not found"));
        if (course.getOwnerId() == null || !course.getOwnerId().equals(userId)) {
            throw new ForbiddenException("Only the draft owner can access or modify this draft");
        }
        if (course.getStatus() != CourseStatus.DRAFT) {
            throw new BadRequestException("Course is not a draft");
        }
        return course;
    }

    private void ensureNoDuplicateActiveCourse(Long collegeId, String name, Long excludeCourseId) {
        String normIncoming = normalizeName(name);
        for (Course ec : courseRepository.findByCollegeId(collegeId)) {
            if (ec.isDeleted() || ec.getStatus() == CourseStatus.DRAFT) continue;
            if (excludeCourseId != null && excludeCourseId.equals(ec.getId())) continue;
            if (normalizeName(ec.getName()).equals(normIncoming)) {
                throw new DuplicateResourceException("A course named '" + ec.getName() + "' already exists in your college");
            }
        }
    }

    private Long resolveStudentCollegeId(Student student) {
        Long colId = student.getEffectiveCollegeId();
        if (colId != null) return colId;
        Long uniId = student.getUniversity() != null ? student.getUniversity().getId() : null;
        if (uniId != null && student.getCollege() != null && !student.getCollege().isBlank()) {
            String colName = student.getCollege().trim();
            return collegeRepository.findByUniversityId(uniId).stream()
                    .filter(c -> c.getName() != null && c.getName().trim().equalsIgnoreCase(colName))
                    .map(College::getId)
                    .findFirst()
                    .orElse(null);
        }
        return null;
    }

    private void validateSupportedFile(String filename, String rawContentType) {
        String lower = filename.toLowerCase(Locale.ROOT);
        String ct = rawContentType != null ? rawContentType.toLowerCase(Locale.ROOT) : "";
        boolean validExt = lower.endsWith(".pdf") || lower.endsWith(".pptx") || lower.endsWith(".ppt")
                || lower.endsWith(".ppsx") || lower.endsWith(".pps") || lower.endsWith(".potx")
                || lower.endsWith(".pptm") || lower.endsWith(".doc") || lower.endsWith(".docx")
                || lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".csv");
        boolean validMime = ct.contains("pdf") || ct.contains("presentation") || ct.contains("powerpoint")
                || ct.contains("word") || ct.contains("text/") || ct.contains("octet-stream");
        if (!validExt && !validMime) {
            throw new BadRequestException("Unsupported file type. Upload PDF, PPT/PPTX, DOC/DOCX, or TXT.");
        }
    }

    private DraftCourseDto toDraftDto(Course draft) {
        List<ParseJobDto> jobs = jobRepository.findByCourseIdOrderByCreatedAtAsc(draft.getId())
                .stream()
                .map(this::toJobDto)
                .toList();
        Syllabus syl = syllabusRepository.findByCourseId(draft.getId()).orElse(null);
        List<TopicDto> topics = syl != null
                ? topicRepository.findBySyllabusId(syl.getId()).stream().map(this::toTopicDto).toList()
                : List.of();
        return new DraftCourseDto(
                draft.getId(),
                draft.getName(),
                draft.getCode(),
                draft.getCollege() != null ? draft.getCollege().getId() : null,
                draft.getEffectiveCourseType(),
                jobs,
                topics,
                draft.getCreatedAt()
        );
    }

    private ParseJobDto toJobDto(SyllabusParseJob j) {
        return new ParseJobDto(
                j.getId(),
                j.getCourseId(),
                j.getFileName(),
                j.getStatus().name(),
                j.getProgress(),
                j.getTopicCount(),
                j.isFileStored(),
                j.getSuggestedCourseType(),
                j.getErrorMessage()
        );
    }

    private TopicDto toTopicDto(Topic t) {
        return new TopicDto(
                t.getId(),
                t.getChapterTitle(),
                t.getOrderIndex(),
                t.getEstimatedHours(),
                t.getContentExcerpt(),
                t.getComplexity() != null ? t.getComplexity() : "medium",
                t.getIsCore() != null ? t.getIsCore() : true,
                t.getCustomMinutes(),
                t.getReviewDataJson(),
                t.getSlideCount()
        );
    }

    private static String normalizeName(String s) {
        if (s == null) return "";
        return s.toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9\\u0600-\\u06FF\\s]", " ")
                .replaceAll("\\s+", " ")
                .trim();
    }

    private static int levenshtein(String a, String b) {
        int[][] dp = new int[a.length() + 1][b.length() + 1];
        for (int i = 0; i <= a.length(); i++) dp[i][0] = i;
        for (int j = 0; j <= b.length(); j++) dp[0][j] = j;
        for (int i = 1; i <= a.length(); i++) {
            for (int j = 1; j <= b.length(); j++) {
                int cost = a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1;
                dp[i][j] = Math.min(Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1), dp[i - 1][j - 1] + cost);
            }
        }
        return dp[a.length()][b.length()];
    }
}
