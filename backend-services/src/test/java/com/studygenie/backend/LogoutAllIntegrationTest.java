package com.studygenie.backend;

import com.studygenie.backend.entity.RefreshToken;
import com.studygenie.backend.entity.Student;
import com.studygenie.backend.entity.enums.Role;
import com.studygenie.backend.repository.RefreshTokenRepository;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.security.JwtService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
public class LogoutAllIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private StudentRepository studentRepository;
    @Autowired private RefreshTokenRepository refreshTokenRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private JwtService jwtService;

    @Test
    void logoutAllRevokesOnlyAuthenticatedUsersActiveRefreshTokens() throws Exception {
        String suffix = String.valueOf(System.nanoTime());
        Student userA = studentRepository.save(Student.builder()
                .fullName("Logout A")
                .email("logout-a-" + suffix + "@test.edu")
                .password(passwordEncoder.encode("Pass1234!"))
                .role(Role.STUDENT)
                .build());
        Student userB = studentRepository.save(Student.builder()
                .fullName("Logout B")
                .email("logout-b-" + suffix + "@test.edu")
                .password(passwordEncoder.encode("Pass1234!"))
                .role(Role.STUDENT)
                .build());

        refreshTokenRepository.save(RefreshToken.builder()
                .student(userA)
                .tokenHash("hash-a-1-" + suffix)
                .expiresAt(LocalDateTime.now().plusDays(7))
                .rememberMe(false)
                .revoked(false)
                .build());
        refreshTokenRepository.save(RefreshToken.builder()
                .student(userA)
                .tokenHash("hash-a-2-" + suffix)
                .expiresAt(LocalDateTime.now().plusDays(7))
                .rememberMe(true)
                .revoked(false)
                .build());
        refreshTokenRepository.save(RefreshToken.builder()
                .student(userA)
                .tokenHash("hash-a-old-" + suffix)
                .expiresAt(LocalDateTime.now().plusDays(7))
                .rememberMe(false)
                .revoked(true)
                .build());
        RefreshToken tokenB = refreshTokenRepository.save(RefreshToken.builder()
                .student(userB)
                .tokenHash("hash-b-1-" + suffix)
                .expiresAt(LocalDateTime.now().plusDays(7))
                .rememberMe(false)
                .revoked(false)
                .build());

        String accessA = jwtService.generateAccessToken(userA.getId(), userA.getEmail(), userA.getRole());

        mockMvc.perform(post("/api/users/me/logout-all")
                        .header("Authorization", "Bearer " + accessA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.revokedSessions").value(2))
                .andExpect(jsonPath("$.data.scope").value("refresh_tokens_only"));

        assertThat(refreshTokenRepository.findByStudentId(userA.getId()))
                .allMatch(t -> Boolean.TRUE.equals(t.getRevoked()));
        assertThat(refreshTokenRepository.findById(tokenB.getId()).orElseThrow().getRevoked())
                .isFalse();
    }
}
