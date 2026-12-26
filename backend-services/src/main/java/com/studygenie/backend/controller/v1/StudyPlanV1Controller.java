package com.studygenie.backend.controller.v1;

import com.studygenie.backend.dto.ApiResponse;
import com.studygenie.backend.dto.ai.GeneratePlanRequest;
import com.studygenie.backend.dto.ai.PlanResponseData;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.service.ai.StudyPlanService;
import com.studygenie.backend.service.settings.UserSettingsService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/study-plans")
@Tag(name = "Study Plans V1", description = "Algorithmic study plan generation API")
@SecurityRequirement(name = "bearerAuth")
public class StudyPlanV1Controller {

    private final StudyPlanService studyPlanService;

    @Autowired(required = false)
    private UserSettingsService userSettingsService;

    public StudyPlanV1Controller(StudyPlanService studyPlanService) {
        this.studyPlanService = studyPlanService;
    }

    @Operation(summary = "Generate Study Plan", description = "Generates a study schedule using NORMAL or SURVIVAL mode")
    @PostMapping("/generate")
    public ResponseEntity<ApiResponse<PlanResponseData>> generatePlan(
            @AuthenticationPrincipal AuthenticatedUser user,
            @Valid @RequestBody GeneratePlanRequest request) {

        if (request.topics() == null || request.topics().isEmpty()) {
            return ResponseEntity.badRequest().body(ApiResponse.error(
                    "Cannot generate study plan without syllabus topics. Please upload the course syllabus first.",
                    "NO_SYLLABUS_TOPICS"));
        }
        if (request.examDate() == null || !request.examDate().isAfter(request.startDate())) {
            throw new BadRequestException("Exam date must be after start date.");
        }
        if (request.restWeekdays() != null) {
            for (Integer day : request.restWeekdays()) {
                if (day == null || day < 0 || day > 6) {
                    throw new BadRequestException("Rest weekdays must be between 0 (Monday) and 6 (Sunday).");
                }
            }
        }
        if (user != null && request.getWeekdayHours() == null && userSettingsService != null) {
            userSettingsService.getSavedWeekdayHours(user.id()).ifPresent(request::setWeekdayHours);
        }

        PlanResponseData data = studyPlanService.generateAndSave(request);
        return ResponseEntity.ok(ApiResponse.ok("Study plan generated successfully", data));
    }
}
