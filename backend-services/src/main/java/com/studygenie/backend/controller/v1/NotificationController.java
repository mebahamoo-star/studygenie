package com.studygenie.backend.controller.v1;

import com.studygenie.backend.dto.ApiResponse;
import com.studygenie.backend.dto.notification.NotificationListDto;
import com.studygenie.backend.exception.UnauthorizedException;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.service.notification.NotificationService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/v1/notifications")
@Tag(name = "Notifications", description = "Per-user notification center endpoints")
@SecurityRequirement(name = "bearerAuth")
public class NotificationController {

    private final NotificationService notificationService;

    public NotificationController(NotificationService notificationService) {
        this.notificationService = notificationService;
    }

    private AuthenticatedUser requireUser(AuthenticatedUser userDetails) {
        if (userDetails == null || userDetails.id() == null) {
            throw new UnauthorizedException("Unauthorized");
        }
        return userDetails;
    }

    @GetMapping
    @Operation(summary = "List notifications for current user")
    public ResponseEntity<ApiResponse<NotificationListDto>> getNotifications(
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        AuthenticatedUser user = requireUser(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Notifications fetched", notificationService.getNotifications(user.id())));
    }

    @PostMapping("/{id}/read")
    @Operation(summary = "Mark a notification as read")
    public ResponseEntity<ApiResponse<NotificationListDto>> markAsRead(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        AuthenticatedUser user = requireUser(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Notification marked as read", notificationService.markAsRead(user.id(), id)));
    }

    @PostMapping("/read-all")
    @Operation(summary = "Mark all notifications as read")
    public ResponseEntity<ApiResponse<Map<String, Long>>> markAllAsRead(
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        AuthenticatedUser user = requireUser(userDetails);
        long unreadCount = notificationService.markAllAsRead(user.id());
        return ResponseEntity.ok(ApiResponse.ok("All notifications marked as read", Map.of("unreadCount", unreadCount)));
    }

    @PostMapping("/active-chat")
    @Operation(summary = "Set or clear currently viewed course chat channel")
    public ResponseEntity<ApiResponse<Map<String, Long>>> setActiveChat(
            @AuthenticationPrincipal AuthenticatedUser userDetails,
            @RequestBody(required = false) Map<String, Object> body) {
        AuthenticatedUser user = requireUser(userDetails);
        Long courseId = null;
        String channel = null;
        if (body != null) {
            Object rawCourseId = body.get("courseId");
            if (rawCourseId instanceof Number num) {
                courseId = num.longValue();
            } else if (rawCourseId instanceof String s && !s.isBlank()) {
                try {
                    courseId = Long.parseLong(s.trim());
                } catch (NumberFormatException ignored) {}
            }
            Object rawChannel = body.get("channel");
            if (rawChannel instanceof String s) {
                channel = s;
            }
        }
        long unreadCount = notificationService.setActiveChatView(user.id(), courseId, channel);
        return ResponseEntity.ok(ApiResponse.ok("Active chat updated", Map.of("unreadCount", unreadCount)));
    }
}
