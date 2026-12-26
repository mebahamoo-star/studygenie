package com.studygenie.backend.controller.v1;

import com.studygenie.backend.dto.ApiResponse;
import com.studygenie.backend.dto.feedback.ExamCheckinRequest;
import com.studygenie.backend.dto.feedback.PendingExamCheckinDto;
import com.studygenie.backend.exception.UnauthorizedException;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.service.feedback.PostExamCheckinService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/v1/exams")
@Tag(name = "Post-Exam Check-in", description = "Inline dashboard check-in for the most recent past exam")
@SecurityRequirement(name = "bearerAuth")
public class PostExamCheckinController {

    private final PostExamCheckinService checkinService;

    public PostExamCheckinController(PostExamCheckinService checkinService) {
        this.checkinService = checkinService;
    }

    @Operation(summary = "Get pending post-exam check-in for the authenticated user")
    @GetMapping("/pending-checkin")
    public ResponseEntity<ApiResponse<PendingExamCheckinDto>> getPendingCheckin(
            @AuthenticationPrincipal AuthenticatedUser user) {
        if (user == null) {
            throw new UnauthorizedException("Authentication required.");
        }
        PendingExamCheckinDto pending = checkinService.getPendingCheckin(user.id()).orElse(null);
        return ResponseEntity.ok(ApiResponse.ok(
                pending != null ? "Pending post-exam check-in fetched" : "No pending post-exam check-in",
                pending
        ));
    }

    @Operation(summary = "Submit or update post-exam check-in feedback for an owned exam")
    @PostMapping("/{examId}/checkin")
    public ResponseEntity<ApiResponse<Map<String, Boolean>>> submitCheckin(
            @PathVariable("examId") Long examId,
            @RequestBody ExamCheckinRequest request,
            @AuthenticationPrincipal AuthenticatedUser user) {
        if (user == null) {
            throw new UnauthorizedException("Authentication required.");
        }
        checkinService.submitCheckin(user.id(), examId, request);
        return ResponseEntity.ok(ApiResponse.ok("Check-in saved", Map.of("success", true)));
    }

    @Operation(summary = "Dismiss the post-exam check-in card for an owned exam")
    @PostMapping("/{examId}/checkin/dismiss")
    public ResponseEntity<ApiResponse<Map<String, Boolean>>> dismissCheckin(
            @PathVariable("examId") Long examId,
            @AuthenticationPrincipal AuthenticatedUser user) {
        if (user == null) {
            throw new UnauthorizedException("Authentication required.");
        }
        checkinService.dismissCheckin(user.id(), examId);
        return ResponseEntity.ok(ApiResponse.ok("Check-in dismissed", Map.of("success", true)));
    }
}
