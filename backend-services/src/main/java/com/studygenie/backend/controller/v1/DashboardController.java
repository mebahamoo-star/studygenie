package com.studygenie.backend.controller.v1;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.dto.ApiResponse;
import com.studygenie.backend.dto.ai.Task;
import com.studygenie.backend.dto.browse.CollegeDto;
import com.studygenie.backend.dto.browse.CourseDto;
import com.studygenie.backend.dto.exam.CommunityExamChallengeDto;
import com.studygenie.backend.dto.exam.ExamDto;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.exception.ResourceNotFoundException;
import com.studygenie.backend.exception.UnauthorizedException;
import com.studygenie.backend.repository.*;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.service.browse.CollegeService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.temporal.TemporalAdjusters;
import java.util.*;

@RestController
@RequestMapping("/api/v1/dashboard")
@Tag(name = "Dashboard", description = "Aggregated read-only dashboard summary endpoint")
@SecurityRequirement(name = "bearerAuth")
public class DashboardController {

    private final StudentRepository studentRepository;
    private final StudyPlanRepository studyPlanRepository;
    private final PlanTaskRepository planTaskRepository;
    private final ExamRepository examRepository;
    private final CourseRepository courseRepository;
    private final SyllabusRepository syllabusRepository;
    private final CollegeService collegeService;
    private final ObjectMapper objectMapper;

    public DashboardController(
            StudentRepository studentRepository,
            StudyPlanRepository studyPlanRepository,
            PlanTaskRepository planTaskRepository,
            ExamRepository examRepository,
            CourseRepository courseRepository,
            SyllabusRepository syllabusRepository,
            CollegeService collegeService,
            ObjectMapper objectMapper) {
        this.studentRepository = studentRepository;
        this.studyPlanRepository = studyPlanRepository;
        this.planTaskRepository = planTaskRepository;
        this.examRepository = examRepository;
        this.courseRepository = courseRepository;
        this.syllabusRepository = syllabusRepository;
        this.collegeService = collegeService;
        this.objectMapper = objectMapper;
    }

    public record DashboardPlanSummaryDto(
            Long studyPlanId,
            Long courseId,
            String courseName,
            LocalDate examDate,
            String examType,
            String mode,
            Double dailyHours,
            List<Task> tasks,
            int totalTasks,
            int completedTasks,
            int overdueTasks
    ) {}

    public record DashboardSummaryDto(
            List<CourseDto> courses,
            List<DashboardPlanSummaryDto> plans,
            List<ExamDto> exams,
            List<CommunityExamChallengeDto> challenges,
            boolean challengesProfileIncomplete
    ) {}

    @GetMapping("/summary")
    @Transactional(readOnly = true)
    @Operation(summary = "Get batched dashboard summary (courses, weekly plan tasks, exams, challenges teaser)")
    public ResponseEntity<ApiResponse<DashboardSummaryDto>> getDashboardSummary(
            @AuthenticationPrincipal AuthenticatedUser userDetails,
            @RequestParam(value = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(value = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {

        if (userDetails == null || userDetails.id() == null) {
            throw new UnauthorizedException("Unauthorized");
        }
        Long studentId = userDetails.id();

        // 1. Load student + university + collegeRef + enrolledCourses + course.college in 1 statement
        Student student = studentRepository.findByIdWithAffiliationAndCourses(studentId)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found"));

        ZoneId userZone = resolveStudentZone(student);
        LocalDate today = LocalDate.now(userZone);
        LocalDate effectiveFrom = from != null ? from : today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        LocalDate effectiveTo = to != null ? to : effectiveFrom.plusDays(6);

        Long currentUniId = student.getUniversity() != null ? student.getUniversity().getId() : null;
        Long currentCollegeId = student.getEffectiveCollegeId();
        if (currentCollegeId == null && currentUniId != null && student.getCollege() != null && !student.getCollege().isBlank()) {
            String colNameTrimmed = student.getCollege().trim();
            currentCollegeId = collegeService.getCollegesByUniversity(currentUniId).stream()
                    .filter(c -> c.name() != null && c.name().trim().equalsIgnoreCase(colNameTrimmed))
                    .map(CollegeDto::id)
                    .findFirst()
                    .orElse(null);
        }

        // 2. Load student's active StudyPlans (+ course + college)
        List<StudyPlan> activePlans = studyPlanRepository.findActiveByStudentIdWithCourse(studentId);

        Set<Course> myCourseSet = new LinkedHashSet<>();
        if (student.getEnrolledCourses() != null) {
            myCourseSet.addAll(student.getEnrolledCourses());
        }
        for (StudyPlan sp : activePlans) {
            if (sp.getCourse() != null) {
                myCourseSet.add(sp.getCourse());
            }
        }
        List<Course> myActiveCourses = myCourseSet.stream()
                .filter(c -> c.getDeletedAt() == null && c.getStatus() != CourseStatus.DRAFT)
                .toList();

        // 3. Load visible-week PlanTasks for all active plans in 1 statement
        List<PlanTaskRepository.DashboardPlanTaskSummary> weekTaskRows =
                planTaskRepository.findDashboardPlanTasksByStudentId(studentId, effectiveFrom, effectiveTo);
        Map<Long, List<Task>> tasksByPlanId = new HashMap<>();
        for (PlanTaskRepository.DashboardPlanTaskSummary row : weekTaskRows) {
            if (row.getStudyPlanId() == null) continue;
            tasksByPlanId.computeIfAbsent(row.getStudyPlanId(), k -> new ArrayList<>()).add(toTaskDto(row));
        }

        List<StudyPlan> eligiblePlans = new ArrayList<>();
        List<Long> eligiblePlanIds = new ArrayList<>();
        for (StudyPlan sp : activePlans) {
            Course c = sp.getCourse();
            if (c == null || c.getDeletedAt() != null || c.getStatus() == CourseStatus.DRAFT) continue;
            eligiblePlans.add(sp);
            if (sp.getId() != null) {
                eligiblePlanIds.add(sp.getId());
            }
        }

        Map<Long, PlanTaskRepository.StudyPlanTaskCountsProjection> countsByPlanId = new HashMap<>();
        if (!eligiblePlanIds.isEmpty()) {
            for (PlanTaskRepository.StudyPlanTaskCountsProjection row :
                    planTaskRepository.aggregateTaskCountsByStudyPlanIds(eligiblePlanIds, today)) {
                if (row.getStudyPlanId() != null) {
                    countsByPlanId.put(row.getStudyPlanId(), row);
                }
            }
        }

        List<DashboardPlanSummaryDto> planSummaries = new ArrayList<>();
        for (StudyPlan sp : eligiblePlans) {
            Course c = sp.getCourse();
            PlanTaskRepository.StudyPlanTaskCountsProjection counts = countsByPlanId.get(sp.getId());
            int totalTasks = counts != null && counts.getTotalTasks() != null ? counts.getTotalTasks().intValue() : 0;
            int completedTasks = counts != null && counts.getCompletedTasks() != null ? counts.getCompletedTasks().intValue() : 0;
            int overdueTasks = counts != null && counts.getOverdueTasks() != null ? counts.getOverdueTasks().intValue() : 0;
            planSummaries.add(new DashboardPlanSummaryDto(
                    sp.getId(),
                    c.getId(),
                    c.getName(),
                    sp.getExamDate(),
                    sp.getExamType(),
                    sp.getMode(),
                    sp.getDailyHours(),
                    tasksByPlanId.getOrDefault(sp.getId(), List.of()),
                    totalTasks,
                    completedTasks,
                    overdueTasks
            ));
        }

        // 4. Load own exams + university upcoming peer exams in 1 statement
        List<Exam> allScopeExams = (currentUniId != null)
                ? examRepository.findChallengesAndOwnExams(currentUniId, studentId, today)
                : examRepository.findByStudentIdOrderByDateAsc(studentId);

        List<ExamDto> myExamDtos = new ArrayList<>();
        Set<Long> myExamCourseIds = new HashSet<>();
        Set<String> myExamCoursesWithoutId = new HashSet<>();
        List<Exam> peerExams = new ArrayList<>();

        for (Exam e : allScopeExams) {
            if (e == null || e.getStudent() == null || e.getStudent().getId() == null) continue;
            if (Objects.equals(e.getStudent().getId(), studentId)) {
                myExamDtos.add(new ExamDto(
                        e.getId(),
                        e.getCourse(),
                        e.getType(),
                        e.getDate(),
                        e.getProfessor(),
                        e.getUploaderName(),
                        studentId,
                        e.getCourseId()
                ));
                if (e.getCourseId() != null) {
                    myExamCourseIds.add(e.getCourseId());
                } else if (e.getCourse() != null && !e.getCourse().isBlank()) {
                    myExamCoursesWithoutId.add(e.getCourse().trim().toLowerCase(Locale.ROOT));
                }
            } else if (e.getDate() != null && !e.getDate().isBefore(today)) {
                peerExams.add(e);
            }
        }

        boolean challengesProfileIncomplete = (currentUniId == null || currentCollegeId == null);
        Set<Long> allCourseIdsForEnrollment = new LinkedHashSet<>();
        for (Course c : myActiveCourses) {
            if (c.getId() != null) allCourseIdsForEnrollment.add(c.getId());
        }

        // 5. Load college courses for challenges if profile is complete
        record ChallengeGroup(Course matchedCourse, String normalizedName, List<Exam> exams) {}
        Map<String, ChallengeGroup> grouped = new LinkedHashMap<>();
        if (!challengesProfileIncomplete && !peerExams.isEmpty()) {
            List<Course> collegeCourses = courseRepository.findActiveByUniversityAndCollegeId(currentUniId, currentCollegeId);
            Map<Long, Course> courseMapById = new HashMap<>();
            Map<String, Course> courseMapByName = new HashMap<>();
            for (Course c : collegeCourses) {
                if (c.getId() != null) courseMapById.put(c.getId(), c);
                if (c.getName() != null && !c.getName().isBlank()) {
                    courseMapByName.putIfAbsent(c.getName().trim().toLowerCase(Locale.ROOT), c);
                }
            }
            for (Exam e : peerExams) {
                String rawCourseName = e.getCourse() != null ? e.getCourse().trim() : "";
                Course matchedCourse = e.getCourseId() != null ? courseMapById.get(e.getCourseId()) : null;
                String normalizedName = rawCourseName.toLowerCase(Locale.ROOT);
                if (matchedCourse == null && !normalizedName.isEmpty()) {
                    matchedCourse = courseMapByName.get(normalizedName);
                }
                if (matchedCourse == null || matchedCourse.getStatus() != CourseStatus.READY) continue;
                if (Objects.equals(matchedCourse.getOwnerId(), studentId)) continue;

                String courseKey = "id:" + matchedCourse.getId();
                Course finalMatched = matchedCourse;
                grouped.computeIfAbsent(courseKey, k -> new ChallengeGroup(finalMatched, normalizedName, new ArrayList<>()))
                        .exams().add(e);
            }
        }

        Set<Long> challengeCourseIds = new LinkedHashSet<>();
        for (ChallengeGroup group : grouped.values()) {
            Long cid = group.matchedCourse().getId();
            challengeCourseIds.add(cid);
            allCourseIdsForEnrollment.add(cid);
        }

        // 6. Single batched enrollment pairs query covering BOTH myActiveCourses memberCount AND challenges
        Set<Long> enrolledCourseIds = new HashSet<>();
        for (Course c : myActiveCourses) {
            if (c.getId() != null) enrolledCourseIds.add(c.getId());
        }
        Map<Long, Set<Long>> enrollmentsByCourseId = new HashMap<>();
        if (!allCourseIdsForEnrollment.isEmpty()) {
            for (Object[] pair : studentRepository.findEnrollmentPairsByCourseIds(allCourseIdsForEnrollment)) {
                if (pair != null && pair.length >= 2 && pair[0] != null && pair[1] != null) {
                    Long cId = ((Number) pair[0]).longValue();
                    Long sId = ((Number) pair[1]).longValue();
                    enrollmentsByCourseId.computeIfAbsent(cId, k -> new HashSet<>()).add(sId);
                    if (Objects.equals(sId, studentId)) {
                        enrolledCourseIds.add(cId);
                    }
                }
            }
        }

        List<CourseDto> courseDtos = myActiveCourses.stream()
                .map(c -> new CourseDto(
                        c.getId(),
                        c.getName(),
                        c.getCollege() != null ? c.getCollege().getId() : null,
                        c.getStatus(),
                        c.getEffectiveCourseType(),
                        c.getOwnerId(),
                        c.getArchivedAt(),
                        c.getDeletedAt(),
                        enrollmentsByCourseId.getOrDefault(c.getId(), Set.of()).size(),
                        c.isReadOnly()
                ))
                .toList();

        // 7-9. Challenge batched queries (0 statements if challengeCourseIds is empty)
        List<CommunityExamChallengeDto> challengeDtos = new ArrayList<>();
        if (!challengeCourseIds.isEmpty()) {
            Map<Long, List<StudyPlanRepository.CoursePlanProgressProjection>> plansByCourseId = new HashMap<>();
            for (StudyPlanRepository.CoursePlanProgressProjection row : studyPlanRepository.findPlanProgressByCourseIds(challengeCourseIds)) {
                if (row.getCourseId() == null) continue;
                plansByCourseId.computeIfAbsent(row.getCourseId(), k -> new ArrayList<>()).add(row);
                if (Objects.equals(row.getStudentId(), studentId)) {
                    enrolledCourseIds.add(row.getCourseId());
                }
            }

            Map<Long, List<SyllabusRepository.ChallengeSyllabusTopicRow>> syllabusRowsByCourseId = new HashMap<>();
            for (SyllabusRepository.ChallengeSyllabusTopicRow row : syllabusRepository.findChallengeSyllabusAndTopicMetrics(challengeCourseIds)) {
                if (row.getCourseId() != null) {
                    syllabusRowsByCourseId.computeIfAbsent(row.getCourseId(), k -> new ArrayList<>()).add(row);
                }
            }

            record PreparedItem(
                    Course matchedCourse,
                    SyllabusRepository.ChallengeSyllabusTopicRow uploaderMeta,
                    List<SyllabusRepository.ChallengeSyllabusTopicRow> topicRows,
                    List<CommunityExamChallengeDto.ChallengeExamItem> examItems,
                    CommunityExamChallengeDto.ChallengeExamItem nearestExam,
                    Set<Long> studyingStudentIds,
                    List<StudyPlanRepository.CoursePlanProgressProjection> planRows
            ) {}

            List<PreparedItem> prepared = new ArrayList<>();
            Set<Long> allStudyingStudentIds = new LinkedHashSet<>();

            for (ChallengeGroup group : grouped.values()) {
                Course matchedCourse = group.matchedCourse();
                Long matchedCourseId = matchedCourse.getId();
                List<SyllabusRepository.ChallengeSyllabusTopicRow> sylRows =
                        syllabusRowsByCourseId.getOrDefault(matchedCourseId, List.of());
                SyllabusRepository.ChallengeSyllabusTopicRow uploaderMeta = sylRows.isEmpty() ? null : sylRows.get(0);
                if (uploaderMeta != null && Objects.equals(uploaderMeta.getUploaderId(), studentId)) continue;

                boolean isJoined = enrolledCourseIds.contains(matchedCourseId)
                        || myExamCourseIds.contains(matchedCourseId)
                        || (!group.normalizedName().isEmpty() && myExamCoursesWithoutId.contains(group.normalizedName()));
                if (isJoined) continue; // discover scope on dashboard teaser

                Map<String, CommunityExamChallengeDto.ChallengeExamItem> examsByType = new LinkedHashMap<>();
                group.exams().stream()
                        .sorted(Comparator.comparing(Exam::getDate, Comparator.nullsLast(Comparator.naturalOrder())))
                        .forEach(e -> {
                            String exType = (e.getType() != null && !e.getType().isBlank()) ? e.getType().trim() : "Exam";
                            examsByType.putIfAbsent(exType.toUpperCase(Locale.ROOT),
                                    new CommunityExamChallengeDto.ChallengeExamItem(e.getId(), exType, e.getDate(), e.getProfessor()));
                        });
                List<CommunityExamChallengeDto.ChallengeExamItem> examItems = new ArrayList<>(examsByType.values());
                if (examItems.isEmpty()) continue;

                Set<Long> studyingStudentIds = new LinkedHashSet<>();
                for (Exam e : group.exams()) {
                    if (e.getStudent() != null && e.getStudent().getId() != null) studyingStudentIds.add(e.getStudent().getId());
                }
                List<StudyPlanRepository.CoursePlanProgressProjection> planRows = plansByCourseId.getOrDefault(matchedCourseId, List.of());
                for (StudyPlanRepository.CoursePlanProgressProjection sp : planRows) {
                    if (sp.getStudentId() != null) studyingStudentIds.add(sp.getStudentId());
                }
                studyingStudentIds.addAll(enrollmentsByCourseId.getOrDefault(matchedCourseId, Set.of()));
                allStudyingStudentIds.addAll(studyingStudentIds);
                prepared.add(new PreparedItem(matchedCourse, uploaderMeta, sylRows, examItems, examItems.get(0), studyingStudentIds, planRows));
            }

            Map<Long, StudentRepository.CohortStudentProjection> cohortMap = new HashMap<>();
            if (!allStudyingStudentIds.isEmpty()) {
                for (StudentRepository.CohortStudentProjection cs : studentRepository.findCohortProfilesByIdIn(allStudyingStudentIds)) {
                    cohortMap.put(cs.getId(), cs);
                }
            }

            LocalDateTime twentyFourHoursAgo = LocalDateTime.now().minusHours(24);
            LocalDate yesterday = today.minusDays(1);
            String uniName = student.getUniversity() != null ? student.getUniversity().getName() : "University";

            for (PreparedItem item : prepared) {
                Course matchedCourse = item.matchedCourse();
                Set<String> distinctChapters = new HashSet<>();
                int topicsCount = 0;
                double hoursSum = 0.0;
                for (SyllabusRepository.ChallengeSyllabusTopicRow tr : item.topicRows()) {
                    if (tr.getChapterTitle() == null && tr.getEstimatedHours() == null) continue;
                    topicsCount++;
                    if (tr.getChapterTitle() != null) {
                        String ch = tr.getChapterTitle().replaceAll("(?i)\\s*\\(part\\s*\\d+\\)$", "").trim();
                        if (!ch.isBlank()) distinctChapters.add(ch);
                    }
                    hoursSum += (tr.getEstimatedHours() != null && tr.getEstimatedHours() > 0) ? tr.getEstimatedHours() : 0.5;
                }

                int realStudyingCount = Math.max(1, item.studyingStudentIds().size());
                List<CommunityExamChallengeDto.RecentJoinerDto> recentJoiners = new ArrayList<>();
                int activeLast24hCount = 0;
                for (Long sId : item.studyingStudentIds()) {
                    StudentRepository.CohortStudentProjection cs = cohortMap.get(sId);
                    if (cs == null) continue;
                    boolean activeRecent = (cs.getLastActiveAt() != null && !cs.getLastActiveAt().isBefore(twentyFourHoursAgo))
                            || (cs.getLastStudyDate() != null && !cs.getLastStudyDate().isBefore(yesterday));
                    if (activeRecent) activeLast24hCount++;
                    if (cs.getShowInCommunityLists() && recentJoiners.size() < 4) {
                        String display = (cs.getFullName() != null && !cs.getFullName().isBlank()) ? cs.getFullName().trim() : "Classmate";
                        recentJoiners.add(new CommunityExamChallengeDto.RecentJoinerDto(cs.getId(), display, cs.getAvatarUrl()));
                    }
                }

                Integer avgProgress = null;
                if (realStudyingCount >= 3 && !item.planRows().isEmpty()) {
                    double sumPct = 0.0;
                    int planCount = 0;
                    for (StudyPlanRepository.CoursePlanProgressProjection sp : item.planRows()) {
                        long total = sp.getTotalTasks() != null ? sp.getTotalTasks() : 0L;
                        if (total > 0) {
                            long done = sp.getCompletedTasks() != null ? sp.getCompletedTasks() : 0L;
                            sumPct += (done * 100.0) / total;
                            planCount++;
                        }
                    }
                    if (planCount > 0) avgProgress = (int) Math.round(sumPct / planCount);
                }

                Long uploaderId = null;
                String uploader = "Peer Student";
                SyllabusRepository.ChallengeSyllabusTopicRow uMeta = item.uploaderMeta();
                if (uMeta != null && uMeta.getUploaderId() != null
                        && currentUniId.equals(uMeta.getUploaderUniversityId())
                        && Boolean.TRUE.equals(uMeta.getUploaderShowInCommunityLists())) {
                    uploaderId = uMeta.getUploaderId();
                    String fn = uMeta.getUploaderFullName();
                    if (fn != null && !fn.isBlank() && !fn.equalsIgnoreCase("You")) uploader = fn.trim();
                }

                String colName = matchedCourse.getCollege() != null ? matchedCourse.getCollege().getName() : "College";
                challengeDtos.add(new CommunityExamChallengeDto(
                        item.nearestExam().id(),
                        matchedCourse.getId(),
                        matchedCourse.getName(),
                        item.nearestExam().examType(),
                        item.nearestExam().examDate(),
                        item.nearestExam().professor(),
                        uploaderId,
                        uploader,
                        uniName,
                        currentCollegeId,
                        colName,
                        true,
                        distinctChapters.size(),
                        topicsCount,
                        Math.round(hoursSum * 10.0) / 10.0,
                        realStudyingCount,
                        false,
                        item.examItems(),
                        new CommunityExamChallengeDto.ChallengeActivityDto(
                                realStudyingCount, recentJoiners, activeLast24hCount, avgProgress)
                ));
            }

            challengeDtos.sort((a, b) -> {
                if (a.examDate() == null && b.examDate() == null) return Integer.compare(b.peerCount(), a.peerCount());
                if (a.examDate() == null) return 1;
                if (b.examDate() == null) return -1;
                int dateCmp = a.examDate().compareTo(b.examDate());
                return dateCmp != 0 ? dateCmp : Integer.compare(b.peerCount(), a.peerCount());
            });
            if (challengeDtos.size() > 20) {
                challengeDtos = challengeDtos.subList(0, 20);
            }
        }

        return ResponseEntity.ok(ApiResponse.ok(
                "Dashboard summary fetched",
                new DashboardSummaryDto(courseDtos, planSummaries, myExamDtos, challengeDtos, challengesProfileIncomplete)
        ));
    }

    private Task toTaskDto(PlanTaskRepository.DashboardPlanTaskSummary pt) {
        Long topicId = pt.getTopicId();
        String taskType = (pt.getTaskType() != null && !pt.getTaskType().isBlank()) ? pt.getTaskType() : "STUDY";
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
        List<String> subtopics = List.of();
        if (pt.getSubtopicsJson() != null && !pt.getSubtopicsJson().isBlank()) {
            try {
                subtopics = objectMapper.readValue(pt.getSubtopicsJson(), new TypeReference<List<String>>() {});
            } catch (Exception ignored) {
            }
        }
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

    private ZoneId resolveStudentZone(Student student) {
        String tz = student != null ? student.getTimezone() : null;
        if (tz != null && !tz.isBlank()) {
            try {
                return ZoneId.of(tz.trim());
            } catch (Exception ignored) {
            }
        }
        return ZoneId.of("Asia/Amman");
    }
}
