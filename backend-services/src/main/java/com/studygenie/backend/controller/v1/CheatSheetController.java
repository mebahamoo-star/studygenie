package com.studygenie.backend.controller.v1;

import com.studygenie.backend.dto.ApiResponse;
import com.studygenie.backend.exception.UnauthorizedException;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.service.cheatsheet.CheatSheetService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/courses/{courseId}/cheat-sheets")
@Tag(name = "Cheat Sheets", description = "AI-generated chapter review cheat sheet tables")
@SecurityRequirement(name = "bearerAuth")
public class CheatSheetController {

    private final CheatSheetService cheatSheetService;

    public CheatSheetController(CheatSheetService cheatSheetService) {
        this.cheatSheetService = cheatSheetService;
    }

    private Long requireUserId(AuthenticatedUser userDetails) {
        if (userDetails == null || userDetails.id() == null) {
            throw new UnauthorizedException("Unauthorized");
        }
        return userDetails.id();
    }

    @Operation(summary = "List course cheat sheet tables")
    @GetMapping
    public ResponseEntity<ApiResponse<CheatSheetService.CheatSheetListDto>> listCheatSheets(
            @PathVariable Long courseId,
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        return ResponseEntity.ok(ApiResponse.ok(
                "Cheat sheets fetched",
                cheatSheetService.listForCourse(courseId, requireUserId(userDetails))
        ));
    }

    @Operation(summary = "Generate or return cached cheat sheet tables for stored chapter topics")
    @PostMapping("/generate")
    public ResponseEntity<ApiResponse<CheatSheetService.CheatSheetListDto>> generateCheatSheets(
            @PathVariable Long courseId,
            @AuthenticationPrincipal AuthenticatedUser userDetails,
            @RequestBody(required = false) CheatSheetService.GenerateRequest body) {
        return ResponseEntity.ok(ApiResponse.ok(
                "Cheat sheets ready",
                cheatSheetService.generate(courseId, requireUserId(userDetails), body)
        ));
    }

    @Operation(summary = "Update cheat sheet title, cells, pin state, or Test me ratings")
    @PatchMapping("/{sheetId}")
    public ResponseEntity<ApiResponse<CheatSheetService.CheatSheetDto>> updateCheatSheet(
            @PathVariable Long courseId,
            @PathVariable Long sheetId,
            @AuthenticationPrincipal AuthenticatedUser userDetails,
            @RequestBody(required = false) CheatSheetService.UpdateRequest body) {
        return ResponseEntity.ok(ApiResponse.ok(
                "Cheat sheet updated",
                cheatSheetService.update(courseId, sheetId, requireUserId(userDetails), body)
        ));
    }

    @Operation(summary = "Regenerate a single cheat sheet table from stored topics")
    @PostMapping("/{sheetId}/regenerate")
    public ResponseEntity<ApiResponse<CheatSheetService.CheatSheetDto>> regenerateCheatSheet(
            @PathVariable Long courseId,
            @PathVariable Long sheetId,
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        return ResponseEntity.ok(ApiResponse.ok(
                "Cheat sheet regenerated",
                cheatSheetService.regenerateOne(courseId, sheetId, requireUserId(userDetails))
        ));
    }

    @Operation(summary = "Delete a cheat sheet table")
    @DeleteMapping("/{sheetId}")
    public ResponseEntity<ApiResponse<Void>> deleteCheatSheet(
            @PathVariable Long courseId,
            @PathVariable Long sheetId,
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        cheatSheetService.delete(courseId, sheetId, requireUserId(userDetails));
        return ResponseEntity.ok(ApiResponse.ok("Cheat sheet deleted", null));
    }
}
