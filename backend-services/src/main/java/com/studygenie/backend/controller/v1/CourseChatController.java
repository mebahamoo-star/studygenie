package com.studygenie.backend.controller.v1;

import com.studygenie.backend.dto.ApiResponse;
import com.studygenie.backend.dto.chat.*;
import com.studygenie.backend.entity.enums.ChatMessageType;
import com.studygenie.backend.exception.UnauthorizedException;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.service.chat.CourseChatService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageExceptionHandler;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.messaging.simp.annotation.SendToUser;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.List;

@RestController
@RequestMapping("/api/v1/courses/{courseId}/chat")
@Tag(name = "Course Chat", description = "Per-course real-time chat and Q&A endpoints")
@SecurityRequirement(name = "bearerAuth")
public class CourseChatController {

    private final CourseChatService chatService;

    public CourseChatController(CourseChatService chatService) {
        this.chatService = chatService;
    }

    private AuthenticatedUser requireUser(AuthenticatedUser userDetails) {
        if (userDetails == null || userDetails.id() == null) {
            throw new UnauthorizedException("Unauthorized");
        }
        return userDetails;
    }

    private AuthenticatedUser extractStompUser(Principal principal) {
        if (principal instanceof UsernamePasswordAuthenticationToken token
                && token.getPrincipal() instanceof AuthenticatedUser user
                && user.id() != null) {
            return user;
        }
        throw new UnauthorizedException("Unauthorized WebSocket session");
    }

    @MessageMapping("/courses/{courseId}/chat.send")
    public void sendOverStomp(
            @DestinationVariable Long courseId,
            @Valid @Payload SendChatMessageRequest req,
            Principal principal) {
        AuthenticatedUser user = extractStompUser(principal);
        chatService.sendMessage(courseId, user, req);
    }

    @MessageExceptionHandler
    @SendToUser("/queue/errors")
    public ApiResponse<Void> handleStompException(Exception ex) {
        return ApiResponse.error(ex.getMessage() != null ? ex.getMessage() : "Chat error", "CHAT_ERROR");
    }

    @GetMapping("/messages")
    @Operation(summary = "Fetch paginated chat history for a joined course")
    public ResponseEntity<ApiResponse<ChatPageDto>> getMessages(
            @PathVariable Long courseId,
            @AuthenticationPrincipal AuthenticatedUser userDetails,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "30") int size,
            @RequestParam(required = false) ChatMessageType type,
            @RequestParam(required = false) Long topicId) {
        AuthenticatedUser user = requireUser(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Messages fetched", chatService.getMessages(courseId, user, page, size, type, topicId)));
    }

    @GetMapping("/messages/missed")
    @Operation(summary = "Fetch missed chat messages after a given message ID on reconnect")
    public ResponseEntity<ApiResponse<List<ChatMessageDto>>> getMissedMessages(
            @PathVariable Long courseId,
            @AuthenticationPrincipal AuthenticatedUser userDetails,
            @RequestParam(defaultValue = "0") Long afterId) {
        AuthenticatedUser user = requireUser(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Missed messages fetched", chatService.getMissedMessages(courseId, user, afterId)));
    }

    @GetMapping("/messages/{parentId}/thread")
    @Operation(summary = "Fetch a Q&A question and its thread replies")
    public ResponseEntity<ApiResponse<ChatThreadDto>> getThread(
            @PathVariable Long courseId,
            @PathVariable Long parentId,
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        AuthenticatedUser user = requireUser(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Thread fetched", chatService.getThread(courseId, user, parentId)));
    }

    @PostMapping("/messages")
    @Operation(summary = "Send a chat message via REST (also broadcasts over STOMP)")
    public ResponseEntity<ApiResponse<ChatMessageDto>> sendMessageRest(
            @PathVariable Long courseId,
            @AuthenticationPrincipal AuthenticatedUser userDetails,
            @Valid @RequestBody SendChatMessageRequest req) {
        AuthenticatedUser user = requireUser(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Message sent", chatService.sendMessage(courseId, user, req)));
    }

    @DeleteMapping("/messages/{messageId}")
    @Operation(summary = "Soft-delete own message (or as course owner/admin)")
    public ResponseEntity<ApiResponse<Void>> deleteMessage(
            @PathVariable Long courseId,
            @PathVariable Long messageId,
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        AuthenticatedUser user = requireUser(userDetails);
        chatService.deleteMessage(courseId, messageId, user);
        return ResponseEntity.ok(ApiResponse.ok("Message deleted", null));
    }

    @PatchMapping("/messages/{messageId}/answer")
    @Operation(summary = "Mark or unmark a thread reply as best answer")
    public ResponseEntity<ApiResponse<ChatMessageDto>> toggleBestAnswer(
            @PathVariable Long courseId,
            @PathVariable Long messageId,
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        AuthenticatedUser user = requireUser(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Answer status updated", chatService.toggleBestAnswer(courseId, messageId, user)));
    }

    @PatchMapping("/messages/{messageId}/pin")
    @Operation(summary = "Pin or unpin a message (course owner/admin)")
    public ResponseEntity<ApiResponse<ChatMessageDto>> togglePin(
            @PathVariable Long courseId,
            @PathVariable Long messageId,
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        AuthenticatedUser user = requireUser(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Pin status updated", chatService.togglePin(courseId, messageId, user)));
    }

    @PostMapping("/messages/{messageId}/report")
    @Operation(summary = "Report a chat message")
    public ResponseEntity<ApiResponse<Void>> reportMessage(
            @PathVariable Long courseId,
            @PathVariable Long messageId,
            @AuthenticationPrincipal AuthenticatedUser userDetails,
            @Valid @RequestBody ChatReportRequest req) {
        AuthenticatedUser user = requireUser(userDetails);
        chatService.reportMessage(courseId, messageId, user, req);
        return ResponseEntity.ok(ApiResponse.ok("Message reported", null));
    }

    @GetMapping("/pinned")
    @Operation(summary = "List pinned messages in course chat")
    public ResponseEntity<ApiResponse<List<ChatMessageDto>>> getPinnedMessages(
            @PathVariable Long courseId,
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        AuthenticatedUser user = requireUser(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Pinned messages fetched", chatService.getPinnedMessages(courseId, user)));
    }

    @GetMapping("/top-helpers")
    @Operation(summary = "List top helpers in course Q&A")
    public ResponseEntity<ApiResponse<List<TopHelperDto>>> getTopHelpers(
            @PathVariable Long courseId,
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        AuthenticatedUser user = requireUser(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Top helpers fetched", chatService.getTopHelpers(courseId, user)));
    }

    @GetMapping("/unread")
    @Operation(summary = "Get unread message count for course chat")
    public ResponseEntity<ApiResponse<ChatUnreadDto>> getUnreadCount(
            @PathVariable Long courseId,
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        AuthenticatedUser user = requireUser(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Unread count fetched", chatService.getUnreadCount(courseId, user)));
    }

    @PostMapping("/read")
    @Operation(summary = "Mark course chat as read")
    public ResponseEntity<ApiResponse<Void>> markAsRead(
            @PathVariable Long courseId,
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        AuthenticatedUser user = requireUser(userDetails);
        chatService.markAsRead(courseId, user);
        return ResponseEntity.ok(ApiResponse.ok("Marked as read", null));
    }

    @GetMapping("/mutes")
    @Operation(summary = "List muted students in course chat (course owner/admin)")
    public ResponseEntity<ApiResponse<List<ChatMuteDto>>> getMutedStudents(
            @PathVariable Long courseId,
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        AuthenticatedUser user = requireUser(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Muted students fetched", chatService.getMutedStudents(courseId, user)));
    }

    @PostMapping("/mutes")
    @Operation(summary = "Mute a student in course chat (course owner/admin)")
    public ResponseEntity<ApiResponse<ChatMuteDto>> muteStudent(
            @PathVariable Long courseId,
            @AuthenticationPrincipal AuthenticatedUser userDetails,
            @Valid @RequestBody ChatMuteRequest req) {
        AuthenticatedUser user = requireUser(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Student muted", chatService.muteStudent(courseId, user, req)));
    }

    @DeleteMapping("/mutes/{studentId}")
    @Operation(summary = "Unmute a student in course chat (course owner/admin)")
    public ResponseEntity<ApiResponse<Void>> unmuteStudent(
            @PathVariable Long courseId,
            @PathVariable Long studentId,
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        AuthenticatedUser user = requireUser(userDetails);
        chatService.unmuteStudent(courseId, studentId, user);
        return ResponseEntity.ok(ApiResponse.ok("Student unmuted", null));
    }

    @GetMapping("/genie/quota")
    @Operation(summary = "Get daily @Genie question quota for the authenticated student")
    public ResponseEntity<ApiResponse<GenieQuotaDto>> getGenieQuota(
            @PathVariable Long courseId,
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        AuthenticatedUser user = requireUser(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Genie quota fetched", chatService.getGenieQuota(courseId, user)));
    }

    @PostMapping("/messages/{messageId}/retry")
    @Operation(summary = "Retry a failed @Genie reply")
    public ResponseEntity<ApiResponse<ChatMessageDto>> retryGenieMessage(
            @PathVariable Long courseId,
            @PathVariable Long messageId,
            @AuthenticationPrincipal AuthenticatedUser userDetails) {
        AuthenticatedUser user = requireUser(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Genie retry started", chatService.retryGenieMessage(courseId, messageId, user)));
    }

    @PostMapping("/messages/{messageId}/feedback")
    @Operation(summary = "Submit thumbs up/down feedback on a Genie reply")
    public ResponseEntity<ApiResponse<ChatMessageDto>> submitGenieFeedback(
            @PathVariable Long courseId,
            @PathVariable Long messageId,
            @AuthenticationPrincipal AuthenticatedUser userDetails,
            @Valid @RequestBody GenieFeedbackRequest req) {
        AuthenticatedUser user = requireUser(userDetails);
        return ResponseEntity.ok(ApiResponse.ok("Feedback saved", chatService.submitGenieFeedback(courseId, messageId, user, req)));
    }

    @PostMapping("/messages/{messageId}/report-wrong")
    @Operation(summary = "Report an incorrect Genie answer")
    public ResponseEntity<ApiResponse<Void>> reportWrongGenieAnswer(
            @PathVariable Long courseId,
            @PathVariable Long messageId,
            @AuthenticationPrincipal AuthenticatedUser userDetails,
            @Valid @RequestBody ChatReportRequest req) {
        AuthenticatedUser user = requireUser(userDetails);
        chatService.reportWrongGenieAnswer(courseId, messageId, user, req);
        return ResponseEntity.ok(ApiResponse.ok("Wrong answer report submitted", null));
    }
}
