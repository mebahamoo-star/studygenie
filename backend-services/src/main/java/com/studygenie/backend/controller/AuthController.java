package com.studygenie.backend.controller;

import com.studygenie.backend.dto.ApiResponse;
import com.studygenie.backend.dto.auth.*;
import com.studygenie.backend.entity.Student;
import com.studygenie.backend.entity.University;
import com.studygenie.backend.exception.ResourceNotFoundException;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.repository.UniversityRepository;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.service.auth.AuthService;
import com.studygenie.backend.service.auth.OAuthService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@io.swagger.v3.oas.annotations.tags.Tag(name = "Authentication", description = "Endpoints for registering, logging in, token refresh, and OAuth2 social login")
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;
    private final OAuthService oAuthService;
    private final StudentRepository studentRepository;
    private final UniversityRepository universityRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.studygenie.backend.repository.CollegeRepository collegeRepository;

    public AuthController(AuthService authService,
                          OAuthService oAuthService,
                          StudentRepository studentRepository,
                          UniversityRepository universityRepository) {
        this.authService = authService;
        this.oAuthService = oAuthService;
        this.studentRepository = studentRepository;
        this.universityRepository = universityRepository;
    }

    @PostMapping("/register")
    public ResponseEntity<ApiResponse<RegisterResponse>> register(@Valid @RequestBody RegisterRequest request) {
        RegisterResponse response = authService.register(request);
        return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.ok(response.message(), response));
    }

    @PostMapping("/verify-email")
    public ResponseEntity<ApiResponse<AuthResponse>> verifyEmail(@Valid @RequestBody VerifyEmailRequest request) {
        AuthResponse response = authService.verifyEmail(request);
        return ResponseEntity.ok(ApiResponse.ok("Email verified successfully", response));
    }

    @PostMapping("/resend-verification")
    public ResponseEntity<ApiResponse<Void>> resendVerification(@Valid @RequestBody ResendVerificationRequest request) {
        authService.resendVerification(request);
        return ResponseEntity.ok(ApiResponse.ok("Verification code resent to your email.", null));
    }

    @PostMapping("/login")
    public ResponseEntity<ApiResponse<AuthResponse>> login(@Valid @RequestBody LoginRequest request, HttpServletRequest httpRequest) {
        String remoteAddr = httpRequest.getRemoteAddr();
        AuthResponse response = authService.login(request, remoteAddr);
        return ResponseEntity.ok(ApiResponse.ok(response));
    }

    @PostMapping("/refresh")
    public ResponseEntity<ApiResponse<AuthResponse>> refresh(@Valid @RequestBody RefreshRequest request) {
        AuthResponse response = authService.refresh(request);
        return ResponseEntity.ok(ApiResponse.ok(response));
    }

    @PostMapping("/logout")
    public ResponseEntity<ApiResponse<Void>> logout(@Valid @RequestBody LogoutRequest request) {
        authService.logout(request);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @PostMapping("/forgot-password")
    public ResponseEntity<ApiResponse<Void>> forgotPassword(@Valid @RequestBody ForgotPasswordRequest request) {
        authService.forgotPassword(request);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @PostMapping("/verify-reset-code")
    public ResponseEntity<ApiResponse<Void>> verifyResetCode(@Valid @RequestBody VerifyResetCodeRequest request) {
        authService.verifyResetCode(request);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @PostMapping("/reset-password")
    public ResponseEntity<ApiResponse<Void>> resetPassword(@Valid @RequestBody ResetPasswordRequest request) {
        authService.resetPassword(request);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @GetMapping("/oauth/info")
    public ResponseEntity<ApiResponse<OAuthProviderInfo>> getOAuthInfo(@RequestParam(value = "redirectUri", required = false) String redirectUri) {
        OAuthProviderInfo info = oAuthService.getProviderInfo(redirectUri);
        return ResponseEntity.ok(ApiResponse.ok(info));
    }

    @PostMapping("/oauth/login")
    public ResponseEntity<ApiResponse<AuthResponse>> oauthLogin(@Valid @RequestBody OAuthLoginRequest request) {
        AuthResponse response = oAuthService.authenticate(request);
        return ResponseEntity.ok(ApiResponse.ok(response));
    }

    @GetMapping("/me")
    public ResponseEntity<ApiResponse<UserSummary>> getMe(@AuthenticationPrincipal AuthenticatedUser user) {
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        UserSummary summary = authService.getMeFromCurrentRequest(user.id());
        return ResponseEntity.ok(ApiResponse.ok(summary));
    }

    @PutMapping("/me/university")
    @Transactional
    public ResponseEntity<ApiResponse<UserSummary>> updateMyUniversity(
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody Map<String, Long> body) {
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        Long universityId = body != null ? body.get("universityId") : null;
        if (universityId == null) {
            throw new IllegalArgumentException("universityId is required");
        }
        Student student = studentRepository.findById(user.id())
                .orElseThrow(() -> new ResourceNotFoundException("Student not found"));
        University university = universityRepository.findById(universityId)
                .orElseThrow(() -> new ResourceNotFoundException("University not found"));
        student.setUniversity(university);
        Long collegeId = body.get("collegeId");
        if (collegeId != null && collegeRepository != null) {
            com.studygenie.backend.entity.College col = collegeRepository.findById(collegeId)
                    .orElseThrow(() -> new ResourceNotFoundException("College not found"));
            if (col.getUniversity() == null || !col.getUniversity().getId().equals(university.getId())) {
                throw new com.studygenie.backend.exception.BadRequestException("Selected college does not belong to the selected university");
            }
            student.setCollegeRef(col);
            student.setCollege(col.getName());
        }
        studentRepository.save(student);
        UserSummary summary = authService.getMe(user.id());
        return ResponseEntity.ok(ApiResponse.ok("University updated successfully", summary));
    }

    public record UpdateAcademicProfileRequest(Long universityId, Long collegeId, String department) {}

    @PutMapping("/me/academic")
    @Transactional
    public ResponseEntity<ApiResponse<UserSummary>> updateMyAcademicProfile(
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody UpdateAcademicProfileRequest body) {
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        Student student = studentRepository.findById(user.id())
                .orElseThrow(() -> new ResourceNotFoundException("Student not found"));
        if (body != null && body.universityId() != null) {
            University university = universityRepository.findById(body.universityId())
                    .orElseThrow(() -> new ResourceNotFoundException("University not found"));
            student.setUniversity(university);
        }
        if (body != null && body.collegeId() != null && collegeRepository != null) {
            com.studygenie.backend.entity.College col = collegeRepository.findById(body.collegeId())
                    .orElseThrow(() -> new ResourceNotFoundException("College not found"));
            if (student.getUniversity() != null && col.getUniversity() != null
                    && !col.getUniversity().getId().equals(student.getUniversity().getId())) {
                throw new com.studygenie.backend.exception.BadRequestException("Selected college does not belong to your university");
            }
            student.setCollegeRef(col);
            student.setCollege(col.getName());
        }
        if (body != null && body.department() != null) {
            String trimmedDept = body.department().trim();
            student.setDepartment(trimmedDept.isEmpty() ? null : trimmedDept);
        }
        studentRepository.save(student);
        return ResponseEntity.ok(ApiResponse.ok("Academic profile updated", authService.getMe(user.id())));
    }
}
