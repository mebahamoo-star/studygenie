package com.studygenie.backend.controller.v1;



import com.studygenie.backend.dto.ApiResponse;

import com.studygenie.backend.dto.ai.PlanResponseData;

import com.studygenie.backend.dto.browse.CourseCreateRequest;

import com.studygenie.backend.dto.browse.CourseDto;

import com.studygenie.backend.dto.syllabus.TopicDto;

import com.studygenie.backend.service.browse.CourseService;

import io.swagger.v3.oas.annotations.Operation;

import io.swagger.v3.oas.annotations.security.SecurityRequirement;

import io.swagger.v3.oas.annotations.tags.Tag;

import jakarta.validation.Valid;

import org.springframework.http.ResponseEntity;

import org.springframework.security.core.annotation.AuthenticationPrincipal;

import org.springframework.web.bind.annotation.*;



import java.time.LocalDate;

import java.util.List;

import com.studygenie.backend.dto.browse.JoinCourseRequest;



@RestController

@RequestMapping("/api/v1")

@Tag(name = "Courses", description = "Course and syllabus management API")

public class CourseController {



    private final CourseService courseService;
    private final com.studygenie.backend.service.browse.CourseLifecycleService courseLifecycleService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.studygenie.backend.service.browse.CourseDraftService courseDraftService;

    @org.springframework.beans.factory.annotation.Autowired
    public CourseController(
            CourseService courseService,
            com.studygenie.backend.service.browse.CourseLifecycleService courseLifecycleService) {
        this.courseService = courseService;
        this.courseLifecycleService = courseLifecycleService;
    }

    private boolean isAdmin(com.studygenie.backend.security.AuthenticatedUser userDetails) {
        return userDetails != null && (userDetails.role() == com.studygenie.backend.entity.enums.Role.ADMIN
                || userDetails.role() == com.studygenie.backend.entity.enums.Role.MODERATOR);
    }

    private Long requireUserId(com.studygenie.backend.security.AuthenticatedUser userDetails) {
        if (userDetails == null || userDetails.id() == null) {
            throw new com.studygenie.backend.exception.UnauthorizedException("Unauthorized");
        }
        return userDetails.id();
    }



    @Operation(summary = "List all courses across college or system")

    @GetMapping("/courses")

    public ResponseEntity<ApiResponse<List<CourseDto>>> getAllCourses(

            @RequestParam(value = "collegeId", required = false) Long collegeId) {

        List<CourseDto> list = (collegeId != null) 

                ? courseService.getCoursesByCollege(collegeId) 

                : courseService.getAllCourses();

        return ResponseEntity.ok(ApiResponse.ok("Courses fetched successfully", list));

    }



    @Operation(summary = "Get enrolled courses for the authenticated user")

    @SecurityRequirement(name = "bearerAuth")

    @GetMapping("/courses/enrolled")

    public ResponseEntity<ApiResponse<List<CourseDto>>> getEnrolledCourses(

            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {

        Long userId = requireUserId(userDetails);

        return ResponseEntity.ok(ApiResponse.ok("Enrolled courses fetched successfully", courseService.getMyCourses(userId)));

    }



    @Operation(summary = "Enroll in a course")

    @SecurityRequirement(name = "bearerAuth")

    @PostMapping("/courses/{courseId}/enroll")

    public ResponseEntity<ApiResponse<CourseDto>> enrollCourse(

            @PathVariable Long courseId,

            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {

        CourseDto enrolled = courseService.enrollCourse(requireUserId(userDetails), courseId);

        return ResponseEntity.ok(ApiResponse.ok("Course enrolled successfully", enrolled));

    }



    @Operation(summary = "Unenroll from a course")

    @SecurityRequirement(name = "bearerAuth")

    @DeleteMapping("/courses/{courseId}/enroll")

    public ResponseEntity<ApiResponse<Void>> unenrollCourse(

            @PathVariable Long courseId,

            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {

        courseService.unenrollCourse(requireUserId(userDetails), courseId);

        return ResponseEntity.ok(ApiResponse.ok("Course unenrolled successfully", null));

    }



    @Operation(summary = "Batch sync enrolled courses for student")

    @SecurityRequirement(name = "bearerAuth")

    @PostMapping("/courses/sync-enrolled")

    public ResponseEntity<ApiResponse<List<CourseDto>>> syncEnrolledCourses(

            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails,

            @RequestBody List<String> courseIdentifiers) {

        List<CourseDto> enrolled = courseService.syncEnrolledCourses(requireUserId(userDetails), courseIdentifiers);

        return ResponseEntity.ok(ApiResponse.ok("Enrolled courses synced successfully", enrolled));

    }



    @Operation(summary = "List courses for a college")

    @GetMapping("/colleges/{collegeId}/courses")

    public ResponseEntity<ApiResponse<List<CourseDto>>> getCoursesByCollege(@PathVariable Long collegeId) {

        return ResponseEntity.ok(ApiResponse.ok("Courses fetched successfully", courseService.getCoursesByCollege(collegeId)));

    }



    @Operation(summary = "Get a single course")

    @GetMapping("/courses/{courseId}")

    public ResponseEntity<ApiResponse<CourseDto>> getCourse(@PathVariable Long courseId) {

        return ResponseEntity.ok(ApiResponse.ok("Course fetched successfully", courseService.getCourse(courseId)));

    }



    @Operation(summary = "Delete a course (owner or admin only; blocked if other members exist)")
    @SecurityRequirement(name = "bearerAuth")
    @DeleteMapping("/courses/{courseId}")
    public ResponseEntity<ApiResponse<Void>> deleteCourse(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        courseLifecycleService.deleteCourse(courseId, userId, isAdmin(userDetails));
        courseService.clearCoursesCache();
        return ResponseEntity.ok(ApiResponse.ok("Course soft-deleted successfully", null));
    }



    @Operation(summary = "Get preview metadata and topic titles for a course")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/courses/{courseId}/preview")
    public ResponseEntity<ApiResponse<CourseService.CoursePreviewDto>> getCoursePreview(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        return ResponseEntity.ok(ApiResponse.ok(
                "Course preview fetched successfully",
                courseService.getCoursePreview(courseId, userId, isAdmin(userDetails))));
    }

    @Operation(summary = "Get topics for a course (full content for members; titles-only when preview=true for same university)")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/courses/{courseId}/topics")
    public ResponseEntity<ApiResponse<List<TopicDto>>> getCourseTopics(
            @PathVariable Long courseId,
            @RequestParam(value = "preview", defaultValue = "false") boolean preview,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        return ResponseEntity.ok(ApiResponse.ok(
                "Course topics fetched successfully",
                courseService.getCourseTopics(courseId, userId, isAdmin(userDetails), preview)));
    }

    @Operation(summary = "Get completed reading topic IDs for current user in a course")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/courses/{courseId}/topics/completed")
    public ResponseEntity<ApiResponse<List<Long>>> getCompletedTopics(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        return ResponseEntity.ok(ApiResponse.ok(
                "Completed topics fetched successfully",
                courseService.getCompletedTopicIds(courseId, requireUserId(userDetails))));
    }

    @Operation(summary = "Mark a reading topic as completed with self-rating and award XP once per topic")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/{courseId}/topics/{topicId}/complete")
    public ResponseEntity<ApiResponse<com.studygenie.backend.service.browse.CourseService.TopicCompletionResult>> completeTopic(
            @PathVariable Long courseId,
            @PathVariable Long topicId,
            @RequestBody(required = false) java.util.Map<String, String> body,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        String rating = body != null ? body.get("rating") : "GOT_IT";
        var result = courseService.completeReadingTopic(courseId, topicId, requireUserId(userDetails), rating);
        String msg = result.xpGranted() ? "XP_GRANTED" : "Topic already completed";
        return ResponseEntity.ok(ApiResponse.ok(msg, result));
    }

    @Operation(summary = "Update user-edited duration (minutes) for a topic")
    @SecurityRequirement(name = "bearerAuth")
    @PatchMapping("/courses/{courseId}/topics/{topicId}")
    public ResponseEntity<ApiResponse<TopicDto>> updateTopicDuration(
            @PathVariable Long courseId,
            @PathVariable Long topicId,
            @RequestBody java.util.Map<String, Integer> body) {
        Integer minutes = body != null ? body.get("minutes") : null;
        return ResponseEntity.ok(ApiResponse.ok(
                "Topic duration updated",
                courseService.updateTopicDuration(courseId, topicId, minutes)));
    }

    @Operation(summary = "Serve stored syllabus/chapter PDF file for a course")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/courses/{courseId}/files/{fileName}")
    public ResponseEntity<byte[]> getSyllabusFile(
            @PathVariable Long courseId,
            @PathVariable String fileName,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        var file = courseService.getSyllabusFile(courseId, fileName, userId, isAdmin(userDetails));
        String contentType = file.getContentType() != null && !file.getContentType().isBlank()
                ? file.getContentType()
                : "application/pdf";
        return ResponseEntity.ok()
                .header("Content-Type", contentType)
                .header("Content-Disposition", "inline; filename=\"" + file.getFileName().replace("\"", "") + "\"")
                .body(file.getContent());
    }

    @Operation(summary = "Delete a stored syllabus/chapter file for a course (owner or admin only)")
    @SecurityRequirement(name = "bearerAuth")
    @DeleteMapping("/courses/{courseId}/files/{fileName}")
    public ResponseEntity<ApiResponse<Void>> deleteSyllabusFile(
            @PathVariable Long courseId,
            @PathVariable String fileName,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        courseService.deleteSyllabusFile(courseId, fileName, userId, isAdmin(userDetails));
        return ResponseEntity.ok(ApiResponse.ok("Syllabus file deleted successfully", null));
    }



    @Operation(summary = "Add a topic to a course manually")

    @SecurityRequirement(name = "bearerAuth")

    @PostMapping("/courses/{courseId}/topics")

    public ResponseEntity<ApiResponse<TopicDto>> addTopic(

            @PathVariable Long courseId,

            @Valid @RequestBody com.studygenie.backend.dto.syllabus.TopicCreateRequest request) {

        return ResponseEntity.ok(ApiResponse.ok("Topic added successfully",

                courseService.addTopic(courseId, request.chapterTitle(), request.estimatedHours())));

    }



    @Operation(summary = "Delete a topic from a course")

    @SecurityRequirement(name = "bearerAuth")

    @DeleteMapping("/courses/{courseId}/topics/{topicId}")

    public ResponseEntity<ApiResponse<Void>> deleteTopic(

            @PathVariable Long courseId,

            @PathVariable Long topicId,

            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {

        courseService.verifyCanModifySyllabusOrTopics(courseId, userDetails);

        courseService.deleteTopic(courseId, topicId);

        return ResponseEntity.ok(ApiResponse.ok("Topic deleted successfully", null));

    }

    @Operation(summary = "Reset or delete syllabus for a course")

    @SecurityRequirement(name = "bearerAuth")

    @DeleteMapping("/courses/{courseId}/syllabus")

    public ResponseEntity<ApiResponse<Void>> deleteSyllabus(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {

        courseService.verifyCanModifySyllabusOrTopics(courseId, userDetails);

        courseService.deleteSyllabus(courseId);

        return ResponseEntity.ok(ApiResponse.ok("Syllabus reset successfully", null));

    }



    @Operation(summary = "Create a new course under a college")

    @SecurityRequirement(name = "bearerAuth")

    @PostMapping("/colleges/{collegeId}/courses")
    public ResponseEntity<ApiResponse<CourseDto>> createCourse(
            @PathVariable Long collegeId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails,
            @Valid @RequestBody CourseCreateRequest request) {
        Long creatorId = userDetails != null ? userDetails.id() : null;
        return ResponseEntity.ok(ApiResponse.ok("Course created or fetched successfully", courseService.createCourse(collegeId, request.name(), request.courseType(), creatorId)));
    }

    @Operation(summary = "Update course type (Theory, Problem-solving, Mixed)")
    @SecurityRequirement(name = "bearerAuth")
    @PatchMapping("/courses/{courseId}/type")
    public ResponseEntity<ApiResponse<CourseDto>> updateCourseType(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails,
            @RequestBody java.util.Map<String, String> body) {
        requireUserId(userDetails);
        String rawType = body != null ? body.getOrDefault("courseType", body.get("course_type")) : null;
        com.studygenie.backend.entity.enums.CourseType ct = com.studygenie.backend.entity.enums.CourseType.fromString(rawType);
        return ResponseEntity.ok(ApiResponse.ok("Course type updated", courseService.updateCourseType(courseId, ct)));
    }



    @Operation(summary = "Get all generated study plans (per exam) for a course")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/courses/{courseId}/plans")
    public ResponseEntity<ApiResponse<List<PlanResponseData>>> getCoursePlans(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        List<PlanResponseData> data = courseService.getPlans(courseId, userId);
        return ResponseEntity.ok(ApiResponse.ok("Study plans fetched successfully", data));
    }

    @Operation(summary = "Get the generated study plan for a joined course")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/courses/{courseId}/plan")
    public ResponseEntity<ApiResponse<PlanResponseData>> getCoursePlan(
            @PathVariable Long courseId,
            @RequestParam(required = false) String examType,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        PlanResponseData data = courseService.getPlan(courseId, userId, examType);
        return ResponseEntity.ok(ApiResponse.ok("Study plan fetched successfully", data));
    }



        @Operation(summary = "Generate or regenerate study plan for a course")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/{courseId}/plan")
    public ResponseEntity<ApiResponse<PlanResponseData>> generateOrUpdatePlan(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails,
            @Valid @RequestBody JoinCourseRequest body) {
        LocalDate examDate = body.examDate();
        Double dailyHours = body.dailyHours();
        String mode = body.mode();
        Long userId = requireUserId(userDetails);
        PlanResponseData data = courseService.regeneratePlan(
                courseId,
                userId,
                examDate,
                dailyHours,
                mode,
                body.selectedTopicIds(),
                body.restWeekdays(),
                body.weekdayHours(),
                body.clearWeekdayHours(),
                body.prioritizeHardTopics(),
                body.clientToday(),
                body.examType(),
                body.autoDailyTime()
        );
        return ResponseEntity.ok(ApiResponse.ok("Study plan generated successfully", data));
    }

    @Operation(summary = "Estimate deterministic auto daily study time for a course plan")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/{courseId}/plan/auto-daily-time")
    public ResponseEntity<ApiResponse<CourseService.AutoDailyTimeEstimate>> estimateAutoDailyTime(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails,
            @Valid @RequestBody JoinCourseRequest body) {
        Long userId = requireUserId(userDetails);
        CourseService.AutoDailyTimeEstimate estimate = courseService.estimateAutoDailyTime(
                courseId,
                userId,
                body.examDate(),
                body.clientToday(),
                body.selectedTopicIds(),
                body.restWeekdays(),
                body.mode()
        );
        return ResponseEntity.ok(ApiResponse.ok("Auto daily study time estimated", estimate));
    }

    @Operation(summary = "Toggle completion status for a study plan task")
    @SecurityRequirement(name = "bearerAuth")
    @PatchMapping("/courses/{courseId}/plan/tasks/{taskId}")
    public ResponseEntity<ApiResponse<com.studygenie.backend.dto.ai.Task>> togglePlanTaskCompletion(
            @PathVariable Long courseId,
            @PathVariable Long taskId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails,
            @RequestBody java.util.Map<String, Boolean> body) {
        Long userId = requireUserId(userDetails);
        boolean completed = body != null && Boolean.TRUE.equals(body.getOrDefault("isCompleted", body.get("is_completed")));
        boolean wasAlreadyAwarded = false;
        com.studygenie.backend.dto.ai.Task task = courseService.toggleTaskCompletion(courseId, taskId, userId, completed);
        String msg = Boolean.TRUE.equals(task.xpAwarded()) ? "XP_GRANTED" : "Task updated";
        return ResponseEntity.ok(ApiResponse.ok(msg, task));
    }

    @Operation(summary = "Migrate legacy localStorage task completions to server")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/{courseId}/plan/tasks/migrate")
    public ResponseEntity<ApiResponse<PlanResponseData>> migratePlanCompletions(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails,
            @RequestBody java.util.Map<String, List<String>> body) {
        Long userId = requireUserId(userDetails);
        List<String> keys = body != null ? body.getOrDefault("completedKeys", body.get("completed_keys")) : List.of();
        PlanResponseData data = courseService.migrateCompletedTasks(courseId, userId, keys);
        return ResponseEntity.ok(ApiResponse.ok("Task completions migrated", data));
    }

    @Operation(summary = "Reschedule remaining incomplete tasks from today forward (optionally updating examDate)")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/{courseId}/plan/reschedule")
    public ResponseEntity<ApiResponse<PlanResponseData>> reschedulePlan(
            @PathVariable Long courseId,
            @RequestBody(required = false) java.util.Map<String, String> body,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        LocalDate newExamDate = body != null && body.get("examDate") != null && !body.get("examDate").isBlank()
                ? LocalDate.parse(body.get("examDate"))
                : null;
        LocalDate clientToday = body != null && body.get("clientToday") != null && !body.get("clientToday").isBlank()
                ? LocalDate.parse(body.get("clientToday"))
                : null;
        String examType = body != null ? body.get("examType") : null;
        PlanResponseData data = courseService.rescheduleRemainingPlan(courseId, userId, newExamDate, clientToday, examType);
        return ResponseEntity.ok(ApiResponse.ok("Remaining study plan rescheduled", data));
    }

    @Operation(summary = "Archive a study plan as read-only while preserving progress and points")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/{courseId}/plan/archive")
    public ResponseEntity<ApiResponse<PlanResponseData>> archivePlan(
            @PathVariable Long courseId,
            @RequestParam(required = false) String examType,
            @RequestBody(required = false) java.util.Map<String, String> body,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        String resolvedExamType = (examType != null && !examType.isBlank())
                ? examType
                : (body != null ? body.get("examType") : null);
        PlanResponseData data = courseService.archivePlan(courseId, userId, resolvedExamType);
        return ResponseEntity.ok(ApiResponse.ok("Study plan archived", data));
    }

    @Operation(summary = "Join a course and generate a study plan")

    @SecurityRequirement(name = "bearerAuth")

    @PostMapping("/courses/{courseId}/join")

    public ResponseEntity<ApiResponse<PlanResponseData>> joinCourse(

            @PathVariable Long courseId,

            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails,

            @Valid @RequestBody JoinCourseRequest body) {

        

        LocalDate examDate = body.examDate();

        Double dailyHours = body.dailyHours();

        String mode = body.mode();



        Long userId = requireUserId(userDetails);
        if (Boolean.TRUE.equals(body.joinOnly())) {
            PlanResponseData data = courseService.joinCourseOnly(courseId, userId, examDate, body.examType(), body.clientToday());
            return ResponseEntity.ok(ApiResponse.ok("Joined course successfully", data));
        }
        PlanResponseData data = courseService.joinChallenge(courseId, userId, examDate, dailyHours, mode, body.selectedTopicIds(), body.restWeekdays(), body.weekdayHours(), body.examType(), body.autoDailyTime(), body.clientToday());
        return ResponseEntity.ok(ApiResponse.ok("Study plan generated successfully", data));

    }

    @Operation(summary = "Log practice task result (correct/wrong/skipped) and schedule adaptive follow-up")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/{courseId}/plan/tasks/{taskId}/practice-log")
    public ResponseEntity<ApiResponse<CourseService.PracticeLogResult>> logPracticeAttempt(
            @PathVariable Long courseId,
            @PathVariable Long taskId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails,
            @RequestBody java.util.Map<String, Object> body) {
        Long userId = requireUserId(userDetails);
        int correct = body != null && body.get("correctCount") instanceof Number n ? n.intValue()
                : (body != null && body.get("correct_count") instanceof Number n2 ? n2.intValue() : 0);
        int wrong = body != null && body.get("wrongCount") instanceof Number n ? n.intValue()
                : (body != null && body.get("wrong_count") instanceof Number n2 ? n2.intValue() : 0);
        int skipped = body != null && body.get("skippedCount") instanceof Number n ? n.intValue()
                : (body != null && body.get("skipped_count") instanceof Number n2 ? n2.intValue() : 0);
        Object rawToday = body != null ? (body.get("clientToday") != null ? body.get("clientToday") : body.get("client_today")) : null;
        LocalDate clientToday = rawToday != null && !String.valueOf(rawToday).isBlank()
                ? LocalDate.parse(String.valueOf(rawToday))
                : null;
        CourseService.PracticeLogResult result = courseService.logPracticeAttempt(courseId, taskId, userId, correct, wrong, skipped, clientToday);
        return ResponseEntity.ok(ApiResponse.ok(result.xpGranted() ? "XP_GRANTED" : "Practice logged", result));
    }

    @Operation(summary = "List practice files (problem sheets and past exams) for a course")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/courses/{courseId}/practice-files")
    public ResponseEntity<ApiResponse<List<CourseService.PracticeFileDto>>> getPracticeFiles(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        requireUserId(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Practice files fetched", courseService.getPracticeFiles(courseId)));
    }

    @Operation(summary = "Upload a practice file (problem sheet or past exam PDF)")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping(value = "/courses/{courseId}/practice-files", consumes = org.springframework.http.MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ApiResponse<CourseService.PracticeFileDto>> uploadPracticeFile(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails,
            @RequestParam("file") org.springframework.web.multipart.MultipartFile file,
            @RequestParam(value = "title", required = false) String title,
            @RequestParam(value = "fileType", required = false, defaultValue = "PROBLEM_SHEET") String fileType,
            @RequestParam(value = "linkedTopicIds", required = false) List<Long> linkedTopicIds,
            @RequestParam(value = "questionCount", required = false) Integer questionCount) {
        Long userId = requireUserId(userDetails);
        CourseService.PracticeFileDto dto = courseService.uploadPracticeFile(courseId, userId, file, title, fileType, linkedTopicIds, questionCount);
        return ResponseEntity.ok(ApiResponse.ok("Practice file uploaded", dto));
    }

    @Operation(summary = "Update a practice file's linked topics or metadata")
    @SecurityRequirement(name = "bearerAuth")
    @PatchMapping("/courses/{courseId}/practice-files/{fileId}")
    public ResponseEntity<ApiResponse<CourseService.PracticeFileDto>> updatePracticeFile(
            @PathVariable Long courseId,
            @PathVariable Long fileId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails,
            @RequestBody java.util.Map<String, Object> body) {
        requireUserId(userDetails);
        String title = body != null && body.get("title") != null ? String.valueOf(body.get("title")) : null;
        String fileType = body != null && body.get("fileType") != null ? String.valueOf(body.get("fileType")) : null;
        List<Long> linkedTopicIds = null;
        if (body != null && body.get("linkedTopicIds") instanceof List<?> rawList) {
            linkedTopicIds = rawList.stream()
                    .filter(Number.class::isInstance)
                    .map(n -> ((Number) n).longValue())
                    .toList();
        }
        return ResponseEntity.ok(ApiResponse.ok("Practice file updated", courseService.updatePracticeFile(courseId, fileId, title, fileType, linkedTopicIds)));
    }

    @Operation(summary = "Download or view a practice file PDF")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/courses/{courseId}/practice-files/{fileId}/download")
    public ResponseEntity<byte[]> downloadPracticeFile(
            @PathVariable Long courseId,
            @PathVariable Long fileId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        requireUserId(userDetails);
        com.studygenie.backend.entity.PracticeFile pf = courseService.getPracticeFileBlob(courseId, fileId);
        org.springframework.http.MediaType mediaType = org.springframework.http.MediaType.APPLICATION_PDF;
        try {
            if (pf.getContentType() != null && !pf.getContentType().isBlank()) {
                mediaType = org.springframework.http.MediaType.parseMediaType(pf.getContentType());
            }
        } catch (Exception ignored) {}
        return ResponseEntity.ok()
                .contentType(mediaType)
                .header(org.springframework.http.HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + pf.getFileName().replace("\"", "") + "\"")
                .body(pf.getContent());
    }

    @Operation(summary = "Delete a practice file")
    @SecurityRequirement(name = "bearerAuth")
    @DeleteMapping("/courses/{courseId}/practice-files/{fileId}")
    public ResponseEntity<ApiResponse<Void>> deletePracticeFile(
            @PathVariable Long courseId,
            @PathVariable Long fileId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        requireUserId(userDetails);
        courseService.deletePracticeFile(courseId, fileId);
        return ResponseEntity.ok(ApiResponse.ok("Practice file deleted", null));
    }

    @Operation(summary = "Leave a shared course (optionally keeping personal plans and progress)")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/{courseId}/leave")
    public ResponseEntity<ApiResponse<Void>> leaveCourse(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails,
            @RequestBody(required = false) com.studygenie.backend.dto.browse.LeaveCourseRequest request) {
        Long userId = requireUserId(userDetails);
        boolean keepPlansAndProgress = request == null || request.keepPlansAndProgress();
        courseLifecycleService.leaveCourse(courseId, userId, keepPlansAndProgress);
        courseService.clearCoursesCache();
        return ResponseEntity.ok(ApiResponse.ok("Left course successfully", null));
    }

    @Operation(summary = "Archive a course and its chat (owner or admin)")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/{courseId}/archive")
    public ResponseEntity<ApiResponse<CourseDto>> archiveCourse(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        CourseDto dto = courseLifecycleService.archiveCourse(courseId, userId, isAdmin(userDetails));
        courseService.clearCoursesCache();
        return ResponseEntity.ok(ApiResponse.ok("Course archived successfully", dto));
    }

    @Operation(summary = "Unarchive a course (owner or admin)")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/{courseId}/unarchive")
    public ResponseEntity<ApiResponse<CourseDto>> unarchiveCourse(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        CourseDto dto = courseLifecycleService.unarchiveCourse(courseId, userId, isAdmin(userDetails));
        courseService.clearCoursesCache();
        return ResponseEntity.ok(ApiResponse.ok("Course unarchived successfully", dto));
    }

    @Operation(summary = "Transfer course ownership to another active member (owner or admin)")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/{courseId}/transfer-ownership")
    public ResponseEntity<ApiResponse<CourseDto>> transferOwnership(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails,
            @Valid @RequestBody com.studygenie.backend.dto.browse.TransferOwnershipRequest request) {
        Long userId = requireUserId(userDetails);
        CourseDto dto = courseLifecycleService.transferOwnership(courseId, userId, isAdmin(userDetails), request.newOwnerId());
        courseService.clearCoursesCache();
        return ResponseEntity.ok(ApiResponse.ok("Ownership transferred successfully", dto));
    }

    @Operation(summary = "Restore a soft-deleted course within retention period (owner or admin)")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/{courseId}/restore")
    public ResponseEntity<ApiResponse<CourseDto>> restoreCourse(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        CourseDto dto = courseLifecycleService.restoreCourse(courseId, userId, isAdmin(userDetails));
        courseService.clearCoursesCache();
        return ResponseEntity.ok(ApiResponse.ok("Course restored successfully", dto));
    }

    @Operation(summary = "Start a new semester chat while archiving old chat and keeping chapters (owner or admin)")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/{courseId}/new-semester")
    public ResponseEntity<ApiResponse<com.studygenie.backend.dto.browse.CourseChatDto>> startNewSemester(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails,
            @RequestBody(required = false) com.studygenie.backend.dto.browse.StartNewSemesterRequest request) {
        Long userId = requireUserId(userDetails);
        String label = request != null ? request.semesterLabel() : null;
        com.studygenie.backend.dto.browse.CourseChatDto chat = courseLifecycleService.startNewSemester(courseId, userId, isAdmin(userDetails), label);
        courseService.clearCoursesCache();
        return ResponseEntity.ok(ApiResponse.ok("Started new semester chat", chat));
    }

    @Operation(summary = "List active members of a course")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/courses/{courseId}/members")
    public ResponseEntity<ApiResponse<List<com.studygenie.backend.dto.browse.CourseMemberDto>>> getCourseMembers(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        requireUserId(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Course members fetched", courseLifecycleService.getActiveMembers(courseId)));
    }

    @Operation(summary = "List lifecycle audit logs for a course (owner or admin)")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/courses/{courseId}/lifecycle-logs")
    public ResponseEntity<ApiResponse<List<com.studygenie.backend.dto.browse.CourseLifecycleLogDto>>> getLifecycleLogs(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Lifecycle logs fetched", courseLifecycleService.getLifecycleLogs(courseId, userId, isAdmin(userDetails))));
    }

    @Operation(summary = "List chats (active and archived semesters) for a course")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/courses/{courseId}/chats")
    public ResponseEntity<ApiResponse<List<com.studygenie.backend.dto.browse.CourseChatDto>>> getCourseChats(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        requireUserId(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Course chats fetched", courseLifecycleService.getChats(courseId)));
    }

    @Operation(summary = "Anonymize all course chat messages for the authenticated user (data deletion request)")
    @SecurityRequirement(name = "bearerAuth")
    @DeleteMapping("/courses/me/messages")
    public ResponseEntity<ApiResponse<java.util.Map<String, Integer>>> anonymizeMyMessages(
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        int count = courseLifecycleService.anonymizeUserMessages(userId);
        return ResponseEntity.ok(ApiResponse.ok("User messages anonymized", java.util.Map.of("anonymizedCount", count)));
    }

    // =========================================================================
    // Add Course 3-Step Draft Wizard Endpoints
    // =========================================================================

    public record CreateDraftRequest(
            String name,
            String code,
            com.studygenie.backend.entity.enums.CourseType courseType
    ) {}

    public record RenameDraftTopicRequest(String title) {}

    @Operation(summary = "Find similar active courses in the authenticated student's college")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/courses/similar")
    public ResponseEntity<ApiResponse<List<CourseDto>>> findSimilarCourses(
            @RequestParam(value = "name", defaultValue = "") String name,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Similar courses fetched",
                courseDraftService.findSimilarCourses(userId, name)));
    }

    @Operation(summary = "Get the current user's active draft course, if any")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/courses/drafts/current")
    public ResponseEntity<ApiResponse<com.studygenie.backend.service.browse.CourseDraftService.DraftCourseDto>> getCurrentDraft(
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Current draft fetched",
                courseDraftService.getCurrentDraft(userId)));
    }

    @Operation(summary = "Create or update a draft course (Step 1)")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/drafts")
    public ResponseEntity<ApiResponse<com.studygenie.backend.service.browse.CourseDraftService.DraftCourseDto>> createOrUpdateDraft(
            @RequestBody CreateDraftRequest request,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        var draft = courseDraftService.createOrUpdateDraft(
                userId,
                request != null ? request.name() : null,
                request != null ? request.code() : null,
                request != null ? request.courseType() : null
        );
        return ResponseEntity.ok(ApiResponse.ok("Draft course saved", draft));
    }

    @Operation(summary = "Upload and asynchronously parse a chapter/syllabus file into a draft course (Step 2)")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping(value = "/courses/drafts/{courseId}/files", consumes = "multipart/form-data")
    public ResponseEntity<ApiResponse<com.studygenie.backend.service.browse.CourseDraftService.ParseJobDto>> uploadDraftFile(
            @PathVariable Long courseId,
            @RequestParam("file") org.springframework.web.multipart.MultipartFile file,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Draft file queued for analysis",
                courseDraftService.uploadDraftFile(courseId, userId, file)));
    }

    @Operation(summary = "Poll async parse job status for a draft file")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/courses/drafts/{courseId}/files/{jobId}/status")
    public ResponseEntity<ApiResponse<com.studygenie.backend.service.browse.CourseDraftService.ParseJobDto>> getDraftJobStatus(
            @PathVariable Long courseId,
            @PathVariable Long jobId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Parse job status fetched",
                courseDraftService.getJobStatus(courseId, jobId, userId)));
    }

    @Operation(summary = "Retry a failed draft file parse job using stored bytes")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/drafts/{courseId}/files/{jobId}/retry")
    public ResponseEntity<ApiResponse<com.studygenie.backend.service.browse.CourseDraftService.ParseJobDto>> retryDraftJob(
            @PathVariable Long courseId,
            @PathVariable Long jobId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Draft file re-queued",
                courseDraftService.retryJob(courseId, jobId, userId)));
    }

    @Operation(summary = "Remove a file and parse job from a draft course")
    @SecurityRequirement(name = "bearerAuth")
    @DeleteMapping("/courses/drafts/{courseId}/files/{jobId}")
    public ResponseEntity<ApiResponse<Void>> deleteDraftFileJob(
            @PathVariable Long courseId,
            @PathVariable Long jobId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        courseDraftService.deleteDraftFileAndJob(courseId, jobId, userId);
        return ResponseEntity.ok(ApiResponse.ok("Draft file removed", null));
    }

    @Operation(summary = "Rename a topic in a draft course (Step 3)")
    @SecurityRequirement(name = "bearerAuth")
    @PatchMapping("/courses/drafts/{courseId}/topics/{topicId}")
    public ResponseEntity<ApiResponse<TopicDto>> renameDraftTopic(
            @PathVariable Long courseId,
            @PathVariable Long topicId,
            @RequestBody RenameDraftTopicRequest request,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Draft topic renamed",
                courseDraftService.renameDraftTopic(courseId, topicId, userId, request != null ? request.title() : null)));
    }

    @Operation(summary = "Delete a topic in a draft course (Step 3)")
    @SecurityRequirement(name = "bearerAuth")
    @DeleteMapping("/courses/drafts/{courseId}/topics/{topicId}")
    public ResponseEntity<ApiResponse<Void>> deleteDraftTopic(
            @PathVariable Long courseId,
            @PathVariable Long topicId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        courseDraftService.deleteDraftTopic(courseId, topicId, userId);
        return ResponseEntity.ok(ApiResponse.ok("Draft topic deleted", null));
    }

    @Operation(summary = "Confirm and publish a draft course into My Courses (Step 3)")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/drafts/{courseId}/confirm")
    public ResponseEntity<ApiResponse<CourseDto>> confirmDraft(
            @PathVariable Long courseId,
            @RequestBody(required = false) CreateDraftRequest request,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        var confirmed = courseDraftService.confirmDraft(
                courseId,
                userId,
                request != null ? request.name() : null,
                request != null ? request.code() : null,
                request != null ? request.courseType() : null
        );
        return ResponseEntity.ok(ApiResponse.ok("Course confirmed and added", confirmed));
    }

    @Operation(summary = "Cancel and delete a draft course and its uploaded files")
    @SecurityRequirement(name = "bearerAuth")
    @DeleteMapping("/courses/drafts/{courseId}")
    public ResponseEntity<ApiResponse<Void>> cancelDraft(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        courseDraftService.cancelDraft(courseId, userId);
        return ResponseEntity.ok(ApiResponse.ok("Draft course deleted", null));
    }

}

