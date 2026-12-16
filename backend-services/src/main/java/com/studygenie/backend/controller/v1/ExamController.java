package com.studygenie.backend.controller.v1;



import com.studygenie.backend.dto.ApiResponse;

import com.studygenie.backend.dto.exam.CommunityExamChallengeDto;

import com.studygenie.backend.dto.exam.CreateExamRequest;

import com.studygenie.backend.dto.exam.ExamDto;

import com.studygenie.backend.entity.College;

import com.studygenie.backend.entity.Course;

import com.studygenie.backend.entity.Exam;

import com.studygenie.backend.entity.Student;

import com.studygenie.backend.entity.StudyPlan;
import com.studygenie.backend.entity.Syllabus;

import com.studygenie.backend.repository.StudyPlanRepository;

import com.studygenie.backend.entity.enums.CourseStatus;

import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.exception.ResourceNotFoundException;
import com.studygenie.backend.exception.UnauthorizedException;

import com.studygenie.backend.repository.CollegeRepository;

import com.studygenie.backend.repository.CourseRepository;

import com.studygenie.backend.repository.ExamRepository;

import com.studygenie.backend.repository.StudentRepository;

import com.studygenie.backend.repository.SyllabusRepository;

import com.studygenie.backend.repository.TopicRepository;

import com.studygenie.backend.security.AuthenticatedUser;

import io.swagger.v3.oas.annotations.Operation;

import io.swagger.v3.oas.annotations.security.SecurityRequirement;

import io.swagger.v3.oas.annotations.tags.Tag;

import jakarta.validation.Valid;

import org.slf4j.Logger;

import org.slf4j.LoggerFactory;

import org.springframework.data.domain.PageRequest;
import org.springframework.http.ResponseEntity;

import org.springframework.security.core.annotation.AuthenticationPrincipal;

import org.springframework.transaction.annotation.Transactional;

import org.springframework.web.bind.annotation.*;



import java.time.Clock;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.ZoneId;

import java.util.*;

import java.util.stream.Collectors;



@RestController

@RequestMapping("/api/v1/exams")

@Tag(name = "Exams", description = "Endpoints for managing student scheduled exams and countdowns")

@SecurityRequirement(name = "bearerAuth")

public class ExamController {



    private final java.util.Map<String, CachedChallenges> challengesCache = new java.util.concurrent.ConcurrentHashMap<>();

    private record CachedChallenges(long timestamp, List<CommunityExamChallengeDto> list) {}

    public void clearChallengesCache() {
        challengesCache.clear();
    }





    private static final Logger log = LoggerFactory.getLogger(ExamController.class);



    private final ExamRepository examRepository;

    private final StudentRepository studentRepository;

    private final CourseRepository courseRepository;

    private final CollegeRepository collegeRepository;

    private final SyllabusRepository syllabusRepository;

    private final TopicRepository topicRepository;

    private final StudyPlanRepository studyPlanRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.studygenie.backend.repository.PlanTaskRepository planTaskRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private Clock clock;



    public ExamController(ExamRepository examRepository,

                          StudentRepository studentRepository,

                          CourseRepository courseRepository,

                          CollegeRepository collegeRepository,

                          SyllabusRepository syllabusRepository,

                          TopicRepository topicRepository,

                          StudyPlanRepository studyPlanRepository) {

        this.examRepository = examRepository;

        this.studentRepository = studentRepository;

        this.courseRepository = courseRepository;

        this.collegeRepository = collegeRepository;

        this.syllabusRepository = syllabusRepository;

        this.topicRepository = topicRepository;

        this.studyPlanRepository = studyPlanRepository;

    }



    @GetMapping

    @Operation(summary = "Get all exams for current student")

    public ResponseEntity<ApiResponse<List<ExamDto>>> getMyExams(

            @AuthenticationPrincipal AuthenticatedUser userDetails) {

        if (userDetails == null || userDetails.id() == null) {

            throw new com.studygenie.backend.exception.UnauthorizedException("Unauthorized");

        }



        Long studentId = userDetails.id();

        Student student = studentRepository.findById(studentId).orElse(null);

        if (student == null) {

            return ResponseEntity.ok(ApiResponse.ok("Exams fetched successfully", List.of()));

        }



        // Return all exams belonging to this student (both enrolled course exams and target exams)

        List<Exam> exams = examRepository.findByStudentIdOrderByDateAsc(studentId);



        List<ExamDto> list = exams.stream()

                .map(this::toDto)

                .collect(Collectors.toList());

        return ResponseEntity.ok(ApiResponse.ok("Exams fetched successfully", list));

    }



    public ResponseEntity<ApiResponse<List<CommunityExamChallengeDto>>> getCommunityChallenges(
            AuthenticatedUser userDetails,
            String collegeIdRaw,
            int page,
            int size) {
        return getCommunityChallenges(userDetails, collegeIdRaw, "discover", page, size);
    }

    @GetMapping("/challenges")
    @Transactional(readOnly = true)
    @Operation(summary = "Get community exam challenges from peers in same university/college")
    public ResponseEntity<ApiResponse<List<CommunityExamChallengeDto>>> getCommunityChallenges(
            @AuthenticationPrincipal AuthenticatedUser userDetails,
            @RequestParam(value = "college_id", required = false) String collegeIdRaw,
            @RequestParam(value = "scope", defaultValue = "discover") String scopeRaw,
            @RequestParam(value = "page", defaultValue = "0") int page,
            @RequestParam(value = "size", defaultValue = "20") int size) {

        if (userDetails == null || userDetails.id() == null) {
            throw new UnauthorizedException("Unauthorized");
        }

        // Client-supplied college_id is intentionally ignored; scope is always derived from authenticated student.
        String scope = "all".equalsIgnoreCase(scopeRaw != null ? scopeRaw.trim() : "")
                ? "all"
                : "discover";

        Long currentStudentId = userDetails.id();
        int safePage = Math.max(0, page);
        int safeSize = Math.min(Math.max(1, size), 100);

        Student student = studentRepository.findById(currentStudentId)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found"));

        Long currentUniId = student.getUniversity() != null ? student.getUniversity().getId() : null;
        Long currentCollegeId = student.getEffectiveCollegeId();
        if (currentCollegeId == null && currentUniId != null && student.getCollege() != null && !student.getCollege().isBlank()) {
            String colNameTrimmed = student.getCollege().trim();
            currentCollegeId = collegeRepository.findByUniversityId(currentUniId).stream()
                    .filter(c -> c.getName() != null && c.getName().trim().equalsIgnoreCase(colNameTrimmed))
                    .map(College::getId)
                    .findFirst()
                    .orElse(null);
        }
        if (currentUniId == null || currentCollegeId == null) {
            throw new BadRequestException("Choose your college to see challenges", "PROFILE_INCOMPLETE");
        }

        String cacheKey = currentUniId
                + "_" + currentCollegeId
                + "_" + currentStudentId
                + "_" + scope
                + "_p" + safePage
                + "_s" + safeSize;

        CachedChallenges cached = challengesCache.get(cacheKey);
        if (cached != null && (System.currentTimeMillis() - cached.timestamp() < 30_000)) {
            log.debug("getCommunityChallenges (cached) studentId={} uniId={} collegeId={} scope={} page={} size={} count={}",
                    currentStudentId, currentUniId, currentCollegeId, scope, safePage, safeSize, cached.list().size());
            return ResponseEntity.ok(ApiResponse.ok("Community exam challenges fetched", cached.list()));
        }

        Set<Long> enrolledCourseIds = new HashSet<>();
        if (student.getEnrolledCourses() != null) {
            for (Course c : student.getEnrolledCourses()) {
                if (c != null && c.getId() != null) {
                    enrolledCourseIds.add(c.getId());
                }
            }
        }
        for (StudyPlan sp : studyPlanRepository.findByStudentId(currentStudentId)) {
            if (sp != null && sp.getCourse() != null && sp.getCourse().getId() != null) {
                enrolledCourseIds.add(sp.getCourse().getId());
            }
        }

        Set<Long> myExamCourseIds = new HashSet<>();
        Set<String> myExamCoursesWithoutId = new HashSet<>();
        for (Exam ownExam : examRepository.findByStudentIdOrderByDateAsc(currentStudentId)) {
            if (ownExam == null) continue;
            if (ownExam.getCourseId() != null) {
                myExamCourseIds.add(ownExam.getCourseId());
            } else if (ownExam.getCourse() != null && !ownExam.getCourse().isBlank()) {
                myExamCoursesWithoutId.add(ownExam.getCourse().trim().toLowerCase(Locale.ROOT));
            }
        }

        // Load only active courses in the authenticated student's university AND college (never client-supplied)
        List<Course> collegeCourses = courseRepository.findActiveByUniversityAndCollegeId(currentUniId, currentCollegeId);
        Map<Long, Course> courseMapById = new HashMap<>();
        Map<String, Course> courseMapByName = new HashMap<>();
        for (Course c : collegeCourses) {
            if (c.getId() != null) {
                courseMapById.put(c.getId(), c);
            }
            if (c.getName() != null && !c.getName().isBlank()) {
                courseMapByName.putIfAbsent(c.getName().trim().toLowerCase(Locale.ROOT), c);
            }
        }

        // Preload enrollment pairs for courses in this college
        Map<Long, Set<Long>> enrollmentsByCourseId = new HashMap<>();
        try {
            List<Object[]> enrollmentPairs = studentRepository.findAllEnrollmentPairs();
            if (enrollmentPairs != null) {
                for (Object[] pair : enrollmentPairs) {
                    if (pair != null && pair.length >= 2 && pair[0] != null && pair[1] != null) {
                        Long cId = ((Number) pair[0]).longValue();
                        if (courseMapById.containsKey(cId)) {
                            Long sId = ((Number) pair[1]).longValue();
                            enrollmentsByCourseId.computeIfAbsent(cId, k -> new HashSet<>()).add(sId);
                        }
                    }
                }
            }
        } catch (Exception e) {
            log.warn("Could not prefetch enrollment pairs: {}", e.getMessage());
        }

        // Query upcoming peer exams in the student's university using the student's timezone
        ZoneId userZone = resolveStudentZone(student);
        Clock effectiveClock = clock != null ? clock : Clock.systemUTC();
        LocalDate today = LocalDate.now(effectiveClock.withZone(userZone));
        List<Exam> peerExams = examRepository.findUpcomingChallengesByUniversity(
                currentUniId,
                currentStudentId,
                today,
                PageRequest.of(0, 200)
        );

        record ChallengeGroup(Course matchedCourse, String normalizedName, List<Exam> exams) {}
        Map<String, ChallengeGroup> grouped = new LinkedHashMap<>();

        for (Exam e : peerExams) {
            if (e == null) continue;
            String rawCourseName = e.getCourse() != null ? e.getCourse().trim() : "";
            Course matchedCourse = e.getCourseId() != null ? courseMapById.get(e.getCourseId()) : null;
            String normalizedName = rawCourseName.toLowerCase(Locale.ROOT);
            if (matchedCourse == null && !normalizedName.isEmpty()) {
                matchedCourse = courseMapByName.get(normalizedName);
            }
            if (matchedCourse == null) {
                // Only surface challenges tied to an active course in the student's university & college
                continue;
            }
            if (matchedCourse.getStatus() != CourseStatus.READY) {
                // Hide challenges whose syllabus is not READY
                continue;
            }
            if (Objects.equals(matchedCourse.getOwnerId(), currentStudentId)) {
                // Exclude courses created by the current student
                continue;
            }

            String courseKey = "id:" + matchedCourse.getId();
            Course finalMatchedCourse = matchedCourse;
            grouped.computeIfAbsent(courseKey, k -> new ChallengeGroup(finalMatchedCourse, normalizedName, new ArrayList<>()))
                    .exams()
                    .add(e);
        }

        java.time.LocalDateTime twentyFourHoursAgo = java.time.LocalDateTime.now().minusHours(24);
        LocalDate yesterday = today.minusDays(1);

        List<CommunityExamChallengeDto> result = new ArrayList<>();
        for (ChallengeGroup group : grouped.values()) {
            List<Exam> groupExams = group.exams();
            if (groupExams.isEmpty()) continue;

            Course matchedCourse = group.matchedCourse();
            Long matchedCourseId = matchedCourse.getId();

            Syllabus syl = syllabusRepository.findByCourseIdWithUploader(matchedCourseId).orElse(null);
            if (syl != null && syl.getUploadedBy() != null && Objects.equals(syl.getUploadedBy().getId(), currentStudentId)) {
                // Exclude courses uploaded/created by the student
                continue;
            }

            String normKey = group.normalizedName();
            boolean isJoined = enrolledCourseIds.contains(matchedCourseId)
                    || myExamCourseIds.contains(matchedCourseId)
                    || (!normKey.isEmpty() && myExamCoursesWithoutId.contains(normKey));
            if ("discover".equals(scope) && isJoined) {
                // Exclude courses already joined by the student in discover mode
                continue;
            }

            // Build deduplicated exams list for this course sorted by nearest date
            Map<String, CommunityExamChallengeDto.ChallengeExamItem> examsByType = new LinkedHashMap<>();
            groupExams.stream()
                    .sorted(Comparator.comparing(Exam::getDate, Comparator.nullsLast(Comparator.naturalOrder())))
                    .forEach(e -> {
                        String exType = (e.getType() != null && !e.getType().isBlank()) ? e.getType().trim() : "Exam";
                        examsByType.putIfAbsent(exType.toUpperCase(Locale.ROOT),
                                new CommunityExamChallengeDto.ChallengeExamItem(e.getId(), exType, e.getDate(), e.getProfessor()));
                    });
            List<CommunityExamChallengeDto.ChallengeExamItem> examItems = new ArrayList<>(examsByType.values());
            if (examItems.isEmpty()) continue;
            CommunityExamChallengeDto.ChallengeExamItem nearestExam = examItems.get(0);

            String courseName = matchedCourse.getName() != null && !matchedCourse.getName().isBlank()
                    ? matchedCourse.getName()
                    : "Untitled Course";

            List<com.studygenie.backend.entity.Topic> topics = syl != null ? topicRepository.findBySyllabusId(syl.getId()) : List.of();
            int chaptersCount = (int) topics.stream()
                    .map(t -> t.getChapterTitle() != null
                            ? t.getChapterTitle().replaceAll("(?i)\\s*\\(part\\s*\\d+\\)$", "").trim()
                            : "")
                    .filter(s -> !s.isBlank())
                    .distinct()
                    .count();
            int topicsCount = topics.size();
            double estimatedReviewHours = Math.round(
                    topics.stream()
                            .mapToDouble(t -> t.getEstimatedHours() != null && t.getEstimatedHours() > 0 ? t.getEstimatedHours() : 0.5)
                            .sum() * 10.0) / 10.0;

            Set<Long> studyingStudentIds = new LinkedHashSet<>();
            for (Exam e : groupExams) {
                if (e.getStudent() != null && e.getStudent().getId() != null) {
                    studyingStudentIds.add(e.getStudent().getId());
                }
            }
            List<StudyPlan> plans = studyPlanRepository.findByCourseId(matchedCourseId);
            if (plans != null) {
                for (StudyPlan sp : plans) {
                    if (sp.getStudent() != null && sp.getStudent().getId() != null) {
                        studyingStudentIds.add(sp.getStudent().getId());
                    }
                }
            }
            Set<Long> enrolledStudentIds = enrollmentsByCourseId.get(matchedCourseId);
            if (enrolledStudentIds != null) {
                studyingStudentIds.addAll(enrolledStudentIds);
            }
            int realStudyingCount = Math.max(1, studyingStudentIds.size());

            // Activity details (respecting student privacy opt-out)
            List<Student> cohortStudents = studyingStudentIds.isEmpty()
                    ? List.of()
                    : studentRepository.findAllById(studyingStudentIds);
            List<CommunityExamChallengeDto.RecentJoinerDto> recentJoiners = new ArrayList<>();
            int activeLast24hCount = 0;
            for (Student cs : cohortStudents) {
                boolean activeRecent = (cs.getLastActiveAt() != null && !cs.getLastActiveAt().isBefore(twentyFourHoursAgo))
                        || (cs.getLastStudyDate() != null && !cs.getLastStudyDate().isBefore(yesterday));
                if (activeRecent) {
                    activeLast24hCount++;
                }
                if (cs.isShowInCommunityLists() && recentJoiners.size() < 4) {
                    String display = (cs.getFullName() != null && !cs.getFullName().isBlank()) ? cs.getFullName().trim() : "Classmate";
                    recentJoiners.add(new CommunityExamChallengeDto.RecentJoinerDto(cs.getId(), display, cs.getAvatarUrl()));
                }
            }

            Integer avgProgress = null;
            if (realStudyingCount >= 3 && plans != null && !plans.isEmpty() && planTaskRepository != null) {
                double sumPct = 0.0;
                int planCount = 0;
                for (StudyPlan sp : plans) {
                    List<com.studygenie.backend.entity.PlanTask> tasks = planTaskRepository.findByStudyPlanId(sp.getId());
                    if (tasks != null && !tasks.isEmpty()) {
                        long done = tasks.stream().filter(t -> Boolean.TRUE.equals(t.getIsCompleted())).count();
                        sumPct += (done * 100.0) / tasks.size();
                        planCount++;
                    }
                }
                if (planCount > 0) {
                    avgProgress = (int) Math.round(sumPct / planCount);
                }
            }

            CommunityExamChallengeDto.ChallengeActivityDto activity = new CommunityExamChallengeDto.ChallengeActivityDto(
                    realStudyingCount,
                    recentJoiners,
                    activeLast24hCount,
                    avgProgress
            );

            Long uploaderId = null;
            String uploader = "Peer Student";
            if (syl != null && syl.getUploadedBy() != null) {
                Student sylUploader = syl.getUploadedBy();
                Long sylUniId = sylUploader.getUniversity() != null ? sylUploader.getUniversity().getId() : null;
                if (currentUniId.equals(sylUniId) && sylUploader.isShowInCommunityLists()) {
                    uploaderId = sylUploader.getId();
                    uploader = (sylUploader.getFullName() != null && !sylUploader.getFullName().isBlank()
                            && !sylUploader.getFullName().equalsIgnoreCase("You"))
                            ? sylUploader.getFullName().trim()
                            : "Peer Student";
                }
            }

            String uniName = student.getUniversity() != null ? student.getUniversity().getName() : "University";
            String colName = matchedCourse.getCollege() != null ? matchedCourse.getCollege().getName() : "College";

            result.add(new CommunityExamChallengeDto(
                    nearestExam.id(),
                    matchedCourseId,
                    courseName,
                    nearestExam.examType(),
                    nearestExam.examDate(),
                    nearestExam.professor(),
                    uploaderId,
                    uploader,
                    uniName,
                    currentCollegeId,
                    colName,
                    true,
                    chaptersCount,
                    topicsCount,
                    estimatedReviewHours,
                    realStudyingCount,
                    isJoined,
                    examItems,
                    activity
            ));
        }

        result.sort((a, b) -> {
            if (a.examDate() == null && b.examDate() == null) {
                return Integer.compare(b.peerCount(), a.peerCount());
            }
            if (a.examDate() == null) return 1;
            if (b.examDate() == null) return -1;
            int dateCmp = a.examDate().compareTo(b.examDate());
            if (dateCmp != 0) return dateCmp;
            return Integer.compare(b.peerCount(), a.peerCount());
        });

        int fromIdx = safePage * safeSize;
        List<CommunityExamChallengeDto> paged = fromIdx >= result.size()
                ? List.of()
                : result.subList(fromIdx, Math.min(fromIdx + safeSize, result.size()));

        challengesCache.put(cacheKey, new CachedChallenges(System.currentTimeMillis(), paged));
        log.info("getCommunityChallenges studentId={} uniId={} collegeId={} scope={} page={} size={} count={}",
                currentStudentId, currentUniId, currentCollegeId, scope, safePage, safeSize, paged.size());
        return ResponseEntity.ok(ApiResponse.ok("Community exam challenges fetched", paged));
    }

    private ZoneId resolveStudentZone(Student student) {
        if (student != null && student.getTimezone() != null && !student.getTimezone().isBlank()) {
            try {
                return ZoneId.of(student.getTimezone().trim());
            } catch (DateTimeException ignored) {
                log.warn("Invalid timezone '{}' on student {}, falling back to Asia/Amman",
                        student.getTimezone(), student.getId());
            }
        }
        return ZoneId.of("Asia/Amman");
    }



    @PostMapping

    @Transactional

    @Operation(summary = "Create an upcoming exam with student attribution")

    public ResponseEntity<ApiResponse<ExamDto>> createExam(

            @AuthenticationPrincipal AuthenticatedUser userDetails,

            @Valid @RequestBody CreateExamRequest req) {

        if (userDetails == null || userDetails.id() == null) {
            throw new com.studygenie.backend.exception.UnauthorizedException("Unauthorized");
        }

        Student student = studentRepository.findById(userDetails.id())
                .orElseThrow(() -> new ResourceNotFoundException("Authenticated student account not found."));



        String uploader = req.uploaderName();

        if (uploader != null && (uploader.isBlank() || uploader.equalsIgnoreCase("You") || uploader.equalsIgnoreCase("me"))) {

            uploader = null;

        }



        // If uploader not explicitly provided, check if another exam for this course already has an authentic uploader

        if (uploader == null) {

            String courseTarget = req.course().trim();

            uploader = examRepository.findAll().stream()

                    .filter(ex -> ex.getCourse() != null && ex.getCourse().trim().equalsIgnoreCase(courseTarget))

                    .map(Exam::getUploaderName)

                    .filter(name -> name != null && !name.isBlank() && !name.equalsIgnoreCase("You") && !name.equalsIgnoreCase("me"))

                    .findFirst()

                    .orElse(null);

        }



        // If still null, attribute to student creating it (never "You")

        if (uploader == null) {

            uploader = (student.getFullName() != null && !student.getFullName().isBlank() && !student.getFullName().equalsIgnoreCase("You"))

                    ? student.getFullName()

                    : student.getEmail();

        }



        final Student targetStudent = student;
        String trimmedCourseName = req.course().trim();
        String trimmedType = req.type().trim();

        // Strongly associate exam with course in both directions
        final Course linkedCourse;
        if (req.courseId() != null) {
            Course resolved = courseRepository.findById(req.courseId())
                    .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
            final Long resolvedId = resolved.getId();
            boolean alreadyEnrolled = student.getEnrolledCourses().stream()
                    .anyMatch(c -> c.getId().equals(resolvedId));
            if (!alreadyEnrolled) {
                student.getEnrolledCourses().add(resolved);
                studentRepository.save(student);
            }
            linkedCourse = resolved;
        } else {
            linkedCourse = ensureCourseEnrolled(student, trimmedCourseName);
        }

        Optional<Exam> existingExam = Optional.empty();
        if (linkedCourse != null && linkedCourse.getId() != null) {
            existingExam = examRepository.findFirstByStudentIdAndCourseIdAndTypeIgnoreCase(
                    student.getId(), linkedCourse.getId(), trimmedType);
        }
        if (existingExam.isEmpty()) {
            existingExam = examRepository.findFirstByStudentIdAndCourseIgnoreCaseAndTypeIgnoreCase(
                    student.getId(), trimmedCourseName, trimmedType);
        }

        Exam exam = existingExam.orElseGet(() -> Exam.builder()
                .student(targetStudent)
                .course(trimmedCourseName)
                .build());

        exam.setCourse(trimmedCourseName);
        exam.setUploaderName(uploader.trim());
        exam.setType(trimmedType);
        exam.setDate(req.date());
        if (req.professor() != null && !req.professor().isBlank()) {
            exam.setProfessor(req.professor().trim());
        }
        if (linkedCourse != null) {
            exam.setCourseId(linkedCourse.getId());
        }

        exam = examRepository.save(exam);
        challengesCache.clear();



        log.info("Exam '{}' for course '{}' saved by student '{}' (id: {})",

                exam.getType(), exam.getCourse(), exam.getUploaderName(), student.getId());



        return ResponseEntity.ok(ApiResponse.ok("Exam created successfully", toDto(exam)));

    }



    @DeleteMapping("/{id}")

    @Transactional

    @Operation(summary = "Delete an exam")

    public ResponseEntity<ApiResponse<Void>> deleteExam(

            @AuthenticationPrincipal AuthenticatedUser userDetails,

            @PathVariable Long id) {

        if (userDetails == null || userDetails.id() == null) {
            throw new com.studygenie.backend.exception.UnauthorizedException("Unauthorized");
        }

        Long studentId = userDetails.id();

        Exam exam = examRepository.findById(id)

                .orElseThrow(() -> new ResourceNotFoundException("Exam not found"));

        boolean isPrivileged = userDetails.role() == com.studygenie.backend.entity.enums.Role.ADMIN
                || userDetails.role() == com.studygenie.backend.entity.enums.Role.MODERATOR;

        if (!isPrivileged && (exam.getStudent() == null || !exam.getStudent().getId().equals(studentId))) {

            throw new com.studygenie.backend.exception.ForbiddenException("You can only delete your own exams");

        }



        examRepository.delete(exam);

        challengesCache.clear();

        return ResponseEntity.ok(ApiResponse.ok("Exam deleted successfully", null));

    }



    private Course ensureCourseEnrolled(Student student, String courseName) {
        String cleanName = courseName.contains("—")
                ? courseName.split("—")[1].trim()
                : (courseName.contains("-") ? courseName.split("-")[1].trim() : courseName.trim());

        Course course = null;
        if (student.getUniversity() != null && student.getUniversity().getId() != null) {
            List<Course> uniCourses = courseRepository.findActiveByUniversityId(student.getUniversity().getId());
            course = uniCourses.stream()
                    .filter(c -> c.getName() != null && (c.getName().equalsIgnoreCase(cleanName) || c.getName().equalsIgnoreCase(courseName.trim())))
                    .findFirst()
                    .orElse(null);
        } else {
            course = courseRepository.findFirstByNameIgnoreCase(cleanName)
                    .or(() -> courseRepository.findFirstByNameIgnoreCase(courseName.trim()))
                    .orElse(null);
        }

        if (course == null) {
            if (student.getUniversity() == null || student.getUniversity().getId() == null) {
                throw new BadRequestException("No valid course or college found for this exam. Please set your university and college or select an existing course.");
            }
            List<College> uniColleges = collegeRepository.findByUniversityId(student.getUniversity().getId());
            if (uniColleges == null || uniColleges.isEmpty()) {
                throw new BadRequestException("No valid college found for your university to create this course.");
            }
            College targetCollege = uniColleges.stream()
                    .filter(col -> student.getCollege() != null && col.getName() != null
                            && col.getName().trim().equalsIgnoreCase(student.getCollege().trim()))
                    .findFirst()
                    .orElseThrow(() -> new BadRequestException(
                            "No valid college matching '" + (student.getCollege() != null ? student.getCollege() : "")
                                    + "' found for your university. Please select your college or choose an existing course."));

            course = courseRepository.save(Course.builder()
                    .name(cleanName)
                    .college(targetCollege)
                    .status(CourseStatus.NO_SYLLABUS)
                    .build());
        }

        final Long targetCourseId = course.getId();
        boolean alreadyEnrolled = student.getEnrolledCourses().stream()
                .anyMatch(c -> c.getId().equals(targetCourseId) || (c.getName() != null && c.getName().equalsIgnoreCase(cleanName)));
        if (!alreadyEnrolled) {
            student.getEnrolledCourses().add(course);
            studentRepository.save(student);
        }
        return course;
    }



    private ExamDto toDto(Exam e) {

        String uploader = (e.getUploaderName() != null && !e.getUploaderName().isBlank() && !e.getUploaderName().equalsIgnoreCase("You") && !e.getUploaderName().equalsIgnoreCase("me"))

                ? e.getUploaderName()

                : null;



        if (uploader == null) {

            uploader = examRepository.findAll().stream()

                    .filter(other -> other.getCourse() != null && other.getCourse().trim().equalsIgnoreCase(e.getCourse().trim()))

                    .map(Exam::getUploaderName)

                    .filter(name -> name != null && !name.isBlank() && !name.equalsIgnoreCase("You") && !name.equalsIgnoreCase("me"))

                    .findFirst()

                    .orElse(null);

        }



        if (uploader == null) {

            uploader = (e.getStudent() != null && e.getStudent().getFullName() != null && !e.getStudent().getFullName().equalsIgnoreCase("You"))

                    ? e.getStudent().getFullName()

                    : "Peer Student";

        }

        Long sId = e.getStudent() != null ? e.getStudent().getId() : null;
        Long cId = e.getCourseId();
        if (cId == null && e.getCourse() != null) {
            cId = courseRepository.findAll().stream()
                    .filter(c -> c.getName() != null && (c.getName().trim().equalsIgnoreCase(e.getCourse().trim()) || e.getCourse().trim().toLowerCase().contains(c.getName().trim().toLowerCase())))
                    .map(Course::getId)
                    .findFirst()
                    .orElse(null);
        }

        return new ExamDto(
                e.getId(),
                e.getCourse(),
                e.getType(),
                e.getDate(),
                e.getProfessor(),
                uploader,
                sId,
                cId
        );

    }

}

