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



    public CourseController(CourseService courseService) {
        this.courseService = courseService;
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



    @Operation(summary = "Delete a course")

    @SecurityRequirement(name = "bearerAuth")

    @org.springframework.security.access.prepost.PreAuthorize("hasAnyRole('ADMIN', 'MODERATOR')")

    @DeleteMapping("/courses/{courseId}")

    public ResponseEntity<ApiResponse<Void>> deleteCourse(@PathVariable Long courseId) {

        courseService.deleteCourse(courseId);

        return ResponseEntity.ok(ApiResponse.ok("Course deleted successfully", null));

    }



    @Operation(summary = "Get topics for a course")

    @GetMapping("/courses/{courseId}/topics")

    public ResponseEntity<ApiResponse<List<TopicDto>>> getCourseTopics(@PathVariable Long courseId) {

        return ResponseEntity.ok(ApiResponse.ok("Course topics fetched successfully", courseService.getCourseTopics(courseId)));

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
    @GetMapping("/courses/{courseId}/files/{fileName}")
    public ResponseEntity<byte[]> getSyllabusFile(
            @PathVariable Long courseId,
            @PathVariable String fileName) {
        var file = courseService.getSyllabusFile(courseId, fileName);
        String contentType = file.getContentType() != null && !file.getContentType().isBlank()
                ? file.getContentType()
                : "application/pdf";
        return ResponseEntity.ok()
                .header("Content-Type", contentType)
                .header("Content-Disposition", "inline; filename=\"" + file.getFileName().replace("\"", "") + "\"")
                .body(file.getContent());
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

            @Valid @RequestBody CourseCreateRequest request) {

        return ResponseEntity.ok(ApiResponse.ok("Course created or fetched successfully", courseService.createCourse(collegeId, request.name())));

    }



    @Operation(summary = "Get the generated study plan for a joined course")

    @SecurityRequirement(name = "bearerAuth")

    @GetMapping("/courses/{courseId}/plan")

    public ResponseEntity<ApiResponse<PlanResponseData>> getCoursePlan(

            @PathVariable Long courseId,

            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {

        Long userId = requireUserId(userDetails);

        PlanResponseData data = courseService.getPlan(courseId, userId);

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
        PlanResponseData data = courseService.regeneratePlan(courseId, userId, examDate, dailyHours, mode, body.selectedTopicIds(), body.restWeekdays(), body.weekdayHours(), body.clearWeekdayHours());
        return ResponseEntity.ok(ApiResponse.ok("Study plan generated successfully", data));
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

    @Operation(summary = "Reschedule remaining incomplete tasks from today forward")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/courses/{courseId}/plan/reschedule")
    public ResponseEntity<ApiResponse<PlanResponseData>> reschedulePlan(
            @PathVariable Long courseId,
            @AuthenticationPrincipal com.studygenie.backend.security.AuthenticatedUser userDetails) {
        Long userId = requireUserId(userDetails);
        PlanResponseData data = courseService.rescheduleRemainingPlan(courseId, userId);
        return ResponseEntity.ok(ApiResponse.ok("Remaining study plan rescheduled", data));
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

        

        PlanResponseData data = courseService.joinChallenge(courseId, userId, examDate, dailyHours, mode, body.selectedTopicIds(), body.restWeekdays(), body.weekdayHours());

        return ResponseEntity.ok(ApiResponse.ok("Study plan generated successfully", data));

    }

}

