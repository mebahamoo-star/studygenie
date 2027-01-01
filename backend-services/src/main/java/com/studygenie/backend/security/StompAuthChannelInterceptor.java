package com.studygenie.backend.security;

import com.studygenie.backend.entity.enums.Role;
import com.studygenie.backend.repository.StudentRepository;
import io.jsonwebtoken.Claims;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.stereotype.Component;

import java.security.Principal;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Enforces JWT authentication on STOMP CONNECT and course membership on SUBSCRIBE and SEND.
 */
@Component
public class StompAuthChannelInterceptor implements ChannelInterceptor {

    private static final Pattern COURSE_TOPIC_PATTERN = Pattern.compile("^/topic/courses/(\\d+)/chat$");
    private static final Pattern USER_NOTIFICATIONS_TOPIC_PATTERN = Pattern.compile("^/topic/users/(\\d+)/notifications$");
    private static final Pattern COURSE_SEND_PATTERN = Pattern.compile("^/app/courses/(\\d+)/chat\\.send$");

    private final JwtService jwtService;
    private final StudentRepository studentRepository;

    public StompAuthChannelInterceptor(JwtService jwtService, StudentRepository studentRepository) {
        this.jwtService = jwtService;
        this.studentRepository = studentRepository;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null || accessor.getCommand() == null) {
            return message;
        }

        StompCommand command = accessor.getCommand();
        if (StompCommand.CONNECT.equals(command)) {
            authenticateConnect(accessor);
        } else if (StompCommand.SUBSCRIBE.equals(command)) {
            AuthenticatedUser user = requireAuthenticatedUser(accessor.getUser());
            String destination = accessor.getDestination();
            if (destination == null) {
                throw new AccessDeniedException("Missing subscription destination.");
            }
            if ("/user/queue/errors".equals(destination)) {
                return message;
            }
            Matcher userNotifMatcher = USER_NOTIFICATIONS_TOPIC_PATTERN.matcher(destination);
            if (userNotifMatcher.matches()) {
                Long targetUserId = Long.parseLong(userNotifMatcher.group(1));
                if (!user.id().equals(targetUserId)) {
                    throw new AccessDeniedException("Cannot subscribe to another user's notifications.");
                }
                return message;
            }
            Matcher matcher = COURSE_TOPIC_PATTERN.matcher(destination);
            if (!matcher.matches()) {
                throw new AccessDeniedException("Invalid chat subscription destination.");
            }
            Long courseId = Long.parseLong(matcher.group(1));
            requireCourseMember(courseId, user.id());
        } else if (StompCommand.SEND.equals(command)) {
            AuthenticatedUser user = requireAuthenticatedUser(accessor.getUser());
            String destination = accessor.getDestination();
            if (destination == null) {
                throw new AccessDeniedException("Missing message destination.");
            }
            Matcher matcher = COURSE_SEND_PATTERN.matcher(destination);
            if (!matcher.matches()) {
                throw new AccessDeniedException("Invalid chat send destination.");
            }
            Long courseId = Long.parseLong(matcher.group(1));
            requireCourseMember(courseId, user.id());
        }

        return message;
    }

    private void authenticateConnect(StompHeaderAccessor accessor) {
        String authHeader = accessor.getFirstNativeHeader("Authorization");
        if (authHeader == null || authHeader.isBlank()) {
            authHeader = accessor.getFirstNativeHeader("authorization");
        }
        if (authHeader == null || !authHeader.startsWith("Bearer ")) {
            throw new AccessDeniedException("Missing or invalid Authorization header.");
        }

        String token = authHeader.substring(7).trim();
        JwtService.TokenValidationResult result = jwtService.validateToken(token);
        if (result.status() != JwtService.TokenStatus.VALID || result.claims() == null) {
            throw new AccessDeniedException("Invalid or expired JWT token.");
        }

        Claims claims = result.claims();
        Long userId;
        try {
            userId = Long.parseLong(claims.getSubject());
        } catch (NumberFormatException e) {
            throw new AccessDeniedException("Invalid token subject.");
        }

        String email = claims.get("email", String.class);
        Role role = jwtService.extractRole(claims);
        AuthenticatedUser principalUser = new AuthenticatedUser(userId, email, role);
        UsernamePasswordAuthenticationToken auth = new UsernamePasswordAuthenticationToken(
                principalUser,
                null,
                List.of(new SimpleGrantedAuthority("ROLE_" + role.name()))
        );
        accessor.setUser(auth);
    }

    private AuthenticatedUser requireAuthenticatedUser(Principal principal) {
        if (principal instanceof UsernamePasswordAuthenticationToken token
                && token.getPrincipal() instanceof AuthenticatedUser user
                && user.id() != null) {
            return user;
        }
        throw new AccessDeniedException("Unauthenticated WebSocket session.");
    }

    private void requireCourseMember(Long courseId, Long studentId) {
        long count = studentRepository.countEnrollmentByCourseIdAndStudentId(courseId, studentId);
        if (count <= 0) {
            throw new AccessDeniedException("Only students who joined this course can access its chat.");
        }
    }
}
