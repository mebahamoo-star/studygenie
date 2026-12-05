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

import com.studygenie.backend.exception.ResourceNotFoundException;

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

import org.springframework.http.ResponseEntity;

import org.springframework.security.core.annotation.AuthenticationPrincipal;

import org.springframework.transaction.annotation.Transactional;

import org.springframework.web.bind.annotation.*;



import java.time.LocalDate;

import java.util.*;

import java.util.stream.Collectors;



@RestController

@RequestMapping("/api/v1/exams")

@Tag(name = "Exams", description = "Endpoints for managing student scheduled exams and countdowns")

@SecurityRequirement(name = "bearerAuth")

public class ExamController {



    private final java.util.Map<String, CachedChallenges> challengesCache = new java.util.concurrent.ConcurrentHashMap<>();

    private record CachedChallenges(long timestamp, List<CommunityExamChallengeDto> list) {}





    private static final Logger log = LoggerFactory.getLogger(ExamController.class);



    private final ExamRepository examRepository;

    private final StudentRepository studentRepository;

    private final CourseRepository courseRepository;

    private final CollegeRepository collegeRepository;

    private final SyllabusRepository syllabusRepository;

    private final TopicRepository topicRepository;

    private final StudyPlanRepository studyPlanRepository;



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



    @GetMapping("/challenges")

    @Operation(summary = "Get community exam challenges from peers in same university/college")

    public ResponseEntity<ApiResponse<List<CommunityExamChallengeDto>>> getCommunityChallenges(

            @AuthenticationPrincipal AuthenticatedUser userDetails,

            @RequestParam(value = "college_id", required = false) Long collegeId) {

        String cacheKey = (collegeId != null ? collegeId : "all") + "_" + (userDetails != null ? userDetails.id() : "anon");

        CachedChallenges cached = challengesCache.get(cacheKey);

        if (cached != null && (System.currentTimeMillis() - cached.timestamp() < 30_000)) {

            return ResponseEntity.ok(ApiResponse.ok("Community exam challenges fetched", cached.list()));

        }



        Long currentStudentId = userDetails != null ? userDetails.id() : null;

        Student student = currentStudentId != null ? studentRepository.findById(currentStudentId).orElse(null) : null;



        Set<String> enrolledCourseNames = new HashSet<>();

        if (student != null && student.getEnrolledCourses() != null) {

            for (Course c : student.getEnrolledCourses()) {

                if (c.getName() != null) {

                    enrolledCourseNames.add(c.getName().trim().toLowerCase());

                }

            }

        }



        Set<String> myExamCourses = currentStudentId != null

                ? examRepository.findByStudentIdOrderByDateAsc(currentStudentId).stream()

                    .map(e -> e.getCourse().trim().toLowerCase())

                    .collect(Collectors.toSet())

                : Collections.emptySet();



        List<Exam> allExams = examRepository.findAll();

        Map<String, CommunityExamChallengeDto> challengeMap = new LinkedHashMap<>();



        // Preload courses in memory to eliminate N+1 queries

        List<Course> allCourses = courseRepository.findAll();

        Map<String, Course> courseMapByName = new HashMap<>();

        for (Course c : allCourses) {

            if (c.getName() != null) {

                courseMapByName.putIfAbsent(c.getName().trim().toLowerCase(), c);

            }

        }



        // Preload student enrollment pairs for all courses to calculate authentic studying counts
        Map<Long, Set<Long>> enrollmentsByCourseId = new HashMap<>();
        try {
            List<Object[]> enrollmentPairs = studentRepository.findAllEnrollmentPairs();
            if (enrollmentPairs != null) {
                for (Object[] pair : enrollmentPairs) {
                    if (pair != null && pair.length >= 2 && pair[0] != null && pair[1] != null) {
                        Long cId = ((Number) pair[0]).longValue();
                        Long sId = ((Number) pair[1]).longValue();
                        enrollmentsByCourseId.computeIfAbsent(cId, k -> new HashSet<>()).add(sId);
                    }
                }
            }
        } catch (Exception e) {
            log.warn("Could not prefetch enrollment pairs: {}", e.getMessage());
        }

        // Group exams by normalized course name, scoped to the current student's university
        Long currentUniId = (student != null && student.getUniversity() != null)
                ? student.getUniversity().getId()
                : null;

        Map<String, List<Exam>> examsByCourse = new LinkedHashMap<>();

        for (Exam e : allExams) {
            if (currentUniId != null) {
                Long examUniId = (e.getStudent() != null && e.getStudent().getUniversity() != null)
                        ? e.getStudent().getUniversity().getId()
                        : null;
                if (!currentUniId.equals(examUniId)) {
                    continue;
                }
            } else {
                // If the current student has no university attached yet, only show their own exams
                if (currentStudentId == null || e.getStudent() == null || !currentStudentId.equals(e.getStudent().getId())) {
                    continue;
                }
            }

            String courseName = e.getCourse() != null ? e.getCourse().trim() : "";

            if (courseName.isBlank()) continue;

            examsByCourse.computeIfAbsent(courseName.toLowerCase(), k -> new ArrayList<>()).add(e);

        }



        for (Map.Entry<String, List<Exam>> entry : examsByCourse.entrySet()) {

            String key = entry.getKey();

            List<Exam> courseExams = entry.getValue();

            if (courseExams.isEmpty()) continue;



            // Pick the primary representative exam that preserves the original author / peer uploader

            Exam rep = null;

            // 1. Try finding a peer exam (not current student) with a valid uploader name

            for (Exam e : courseExams) {

                boolean isPeer = currentStudentId == null || (e.getStudent() != null && !e.getStudent().getId().equals(currentStudentId));

                String up = e.getUploaderName();

                if (isPeer && up != null && !up.isBlank() && !up.equalsIgnoreCase("You") && !up.equalsIgnoreCase("me")) {

                    rep = e;

                    break;

                }

            }

            // 2. Fall back to any exam with a valid uploader name

            if (rep == null) {

                for (Exam e : courseExams) {

                    String up = e.getUploaderName();

                    if (up != null && !up.isBlank() && !up.equalsIgnoreCase("You") && !up.equalsIgnoreCase("me")) {

                        rep = e;

                        break;

                    }

                }

            }

            // 3. Fall back to earliest created exam

            if (rep == null) {

                rep = courseExams.get(0);

            }



            String courseName = rep.getCourse().trim();

            Course matchedCourse = courseMapByName.get(key);

            Long matchedCourseId = matchedCourse != null ? matchedCourse.getId() : null;



                        int chaptersCount = 0;
            if (matchedCourseId != null) {
                Syllabus syl = syllabusRepository.findByCourseId(matchedCourseId).orElse(null);
                if (syl != null) {
                    chaptersCount = topicRepository.findBySyllabusId(syl.getId()).size();
                }
            }
            boolean hasSyllabus = chaptersCount > 0 || (matchedCourse != null && matchedCourse.getStatus() == CourseStatus.READY);

            boolean isJoined = enrolledCourseNames.contains(key) || myExamCourses.contains(key);

            // Calculate authentic count of distinct students studying this course
            Set<Long> studyingStudentIds = new HashSet<>();
            for (Exam e : courseExams) {
                if (e.getStudent() != null && e.getStudent().getId() != null) {
                    studyingStudentIds.add(e.getStudent().getId());
                }
            }
            if (matchedCourseId != null) {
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
            }
            int realStudyingCount = Math.max(1, studyingStudentIds.size());



            String uploader = (rep.getUploaderName() != null && !rep.getUploaderName().isBlank() && !rep.getUploaderName().equalsIgnoreCase("You") && !rep.getUploaderName().equalsIgnoreCase("me"))

                    ? rep.getUploaderName()

                    : (rep.getStudent() != null && rep.getStudent().getFullName() != null && !rep.getStudent().getFullName().equalsIgnoreCase("You"))

                    ? rep.getStudent().getFullName()

                    : "Peer Student";



            String uniName = (rep.getStudent() != null && rep.getStudent().getUniversity() != null)

                    ? rep.getStudent().getUniversity().getName()

                    : (student != null && student.getUniversity() != null ? student.getUniversity().getName() : "University");



            String colName = (matchedCourse != null && matchedCourse.getCollege() != null)

                    ? matchedCourse.getCollege().getName()

                    : "College";



            CommunityExamChallengeDto dto = new CommunityExamChallengeDto(

                    rep.getId(),

                    matchedCourseId,

                    courseName,

                    rep.getType(),

                    rep.getDate(),

                    rep.getProfessor(),

                    uploader,

                    uniName,

                    colName,

                    hasSyllabus,

                    chaptersCount,

                    realStudyingCount,

                    isJoined

            );



            challengeMap.put(key, dto);

        }



        List<CommunityExamChallengeDto> result = new ArrayList<>(challengeMap.values());

        result.sort((a, b) -> {

            if (a.isJoined() != b.isJoined()) {

                return a.isJoined() ? 1 : -1;

            }

            if (a.examDate() == null) return 1;

            if (b.examDate() == null) return -1;

            return a.examDate().compareTo(b.examDate());

        });



        challengesCache.put(cacheKey, new CachedChallenges(System.currentTimeMillis(), result));

        return ResponseEntity.ok(ApiResponse.ok("Community exam challenges fetched", result));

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

        Optional<Exam> existingExam = examRepository.findFirstByStudentIdAndCourseIgnoreCase(student.getId(), req.course().trim());

        Exam exam = existingExam.orElseGet(() -> Exam.builder()

                .student(targetStudent)

                .course(req.course().trim())

                .build());



        exam.setUploaderName(uploader.trim());

        exam.setType(req.type().trim());

        exam.setDate(req.date());
        if (req.professor() != null && !req.professor().isBlank()) {
            exam.setProfessor(req.professor().trim());
        }

        // Strongly associate exam with course in both directions
        Course linkedCourse = null;
        if (req.courseId() != null) {
            linkedCourse = courseRepository.findById(req.courseId()).orElse(null);
        }
        if (linkedCourse == null) {
            try {
                linkedCourse = ensureCourseEnrolled(student, req.course().trim());
            } catch (Exception ex) {
                log.warn("Non-fatal: could not auto-enroll course for exam {}: {}", req.course(), ex.getMessage());
            }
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
        String cleanName = courseName.contains("—") ? courseName.split("—")[1].trim() : (courseName.contains("-") ? courseName.split("-")[1].trim() : courseName.trim());

        College defaultCollege = collegeRepository.findAll().stream().findFirst().orElse(null);
        if (defaultCollege == null) return null;

        Course course = courseRepository.findAll().stream()
                .filter(c -> c.getName().equalsIgnoreCase(cleanName) || c.getName().equalsIgnoreCase(courseName.trim()))
                .findFirst()
                .orElseGet(() -> {
                    Course nc = Course.builder()
                            .name(cleanName)
                            .college(defaultCollege)
                            .status(CourseStatus.NO_SYLLABUS)
                            .build();
                    return courseRepository.save(nc);
                });

        boolean alreadyEnrolled = student.getEnrolledCourses().stream()
                .anyMatch(c -> c.getId().equals(course.getId()) || c.getName().equalsIgnoreCase(cleanName));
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

