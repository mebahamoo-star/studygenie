package com.studygenie.backend;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.entity.Student;
import com.studygenie.backend.entity.enums.Role;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.repository.UserAvailabilityBlockRepository;
import com.studygenie.backend.repository.UserSettingsRepository;
import com.studygenie.backend.security.JwtService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
public class UserSettingsIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private StudentRepository studentRepository;
    @Autowired private UserSettingsRepository userSettingsRepository;
    @Autowired private UserAvailabilityBlockRepository availabilityBlockRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private JwtService jwtService;

    private Student userA;
    private Student userB;
    private String tokenA;
    private String tokenB;

    @BeforeEach
    void setup() {
        availabilityBlockRepository.deleteAll();
        userSettingsRepository.deleteAll();

        String suffix = String.valueOf(System.nanoTime());
        userA = studentRepository.save(Student.builder()
                .fullName("Alice Settings")
                .email("alice-settings-" + suffix + "@test.edu")
                .password(passwordEncoder.encode("Pass1234!"))
                .role(Role.STUDENT)
                .timezone("Asia/Amman")
                .showInCommunityLists(true)
                .build());
        userB = studentRepository.save(Student.builder()
                .fullName("Bob Settings")
                .email("bob-settings-" + suffix + "@test.edu")
                .password(passwordEncoder.encode("Pass1234!"))
                .role(Role.STUDENT)
                .timezone("UTC")
                .showInCommunityLists(true)
                .build());

        tokenA = jwtService.generateAccessToken(userA.getId(), userA.getEmail(), userA.getRole());
        tokenB = jwtService.generateAccessToken(userB.getId(), userB.getEmail(), userB.getRole());
    }

    @Test
    void unauthenticatedRequestsReturn401() throws Exception {
        mockMvc.perform(get("/api/users/me/settings")).andExpect(status().isUnauthorized());
        mockMvc.perform(patch("/api/users/me/settings")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(put("/api/users/me/availability")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("[]"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void newUserHasSavedSettingsFalseAndPartialPatchPersistsAndIsolatesUsers() throws Exception {
        mockMvc.perform(get("/api/users/me/settings")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hasSavedSettings").value(false))
                .andExpect(jsonPath("$.data.hasSavedAvailability").value(false))
                .andExpect(jsonPath("$.data.availability", hasSize(0)))
                .andExpect(jsonPath("$.data.privacy.showOnLeaderboards").value(true))
                .andExpect(jsonPath("$.data.languageRegion.timezone").value("Asia/Amman"));

        // Save full settings for userA, including a spoofed userId targeting userB
        Map<String, Object> payload = Map.of(
                "userId", userB.getId(),
                "studentId", userB.getId(),
                "pomodoro", Map.of(
                        "focusMinutes", 50,
                        "shortBreakMinutes", 10,
                        "longBreakMinutes", 25,
                        "sessionsBeforeLongBreak", 3,
                        "autoStartBreaks", true,
                        "autoStartNextFocus", true,
                        "soundEnabled", false,
                        "soundVolume", 35
                ),
                "languageRegion", Map.of(
                        "language", "ar",
                        "timezone", "Europe/London",
                        "timeFormat", "24h",
                        "firstDayOfWeek", "SATURDAY"
                ),
                "privacy", Map.of(
                        "showOnLeaderboards", false
                )
        );

        mockMvc.perform(patch("/api/users/me/settings")
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(payload)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hasSavedSettings").value(true))
                .andExpect(jsonPath("$.data.pomodoro.focusMinutes").value(50))
                .andExpect(jsonPath("$.data.pomodoro.shortBreakMinutes").value(10))
                .andExpect(jsonPath("$.data.pomodoro.longBreakMinutes").value(25))
                .andExpect(jsonPath("$.data.pomodoro.sessionsBeforeLongBreak").value(3))
                .andExpect(jsonPath("$.data.pomodoro.autoStartBreaks").value(true))
                .andExpect(jsonPath("$.data.pomodoro.autoStartNextFocus").value(true))
                .andExpect(jsonPath("$.data.pomodoro.soundEnabled").value(false))
                .andExpect(jsonPath("$.data.pomodoro.soundVolume").value(35))
                .andExpect(jsonPath("$.data.pomodoro.browserNotifications").doesNotExist())
                .andExpect(jsonPath("$.data.languageRegion.language").value("ar"))
                .andExpect(jsonPath("$.data.languageRegion.timezone").value("Europe/London"))
                .andExpect(jsonPath("$.data.languageRegion.timeFormat").value("24h"))
                .andExpect(jsonPath("$.data.languageRegion.firstDayOfWeek").value("SATURDAY"))
                .andExpect(jsonPath("$.data.privacy.showOnLeaderboards").value(false));

        // Fresh GET (simulating second device / post-logout login) returns persisted values
        mockMvc.perform(get("/api/users/me/settings")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hasSavedSettings").value(true))
                .andExpect(jsonPath("$.data.pomodoro.focusMinutes").value(50))
                .andExpect(jsonPath("$.data.languageRegion.language").value("ar"))
                .andExpect(jsonPath("$.data.privacy.showOnLeaderboards").value(false));

        // Partial PATCH updates only one field and leaves the rest intact
        mockMvc.perform(patch("/api/users/me/settings")
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"pomodoro\":{\"soundVolume\":80}}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.pomodoro.soundVolume").value(80))
                .andExpect(jsonPath("$.data.pomodoro.focusMinutes").value(50))
                .andExpect(jsonPath("$.data.languageRegion.language").value("ar"));

        // Verify userB was completely unaffected by spoofed userId
        Student freshB = studentRepository.findById(userB.getId()).orElseThrow();
        assertThat(freshB.getTimezone()).isEqualTo("UTC");
        assertThat(freshB.isShowInCommunityLists()).isTrue();
        assertThat(userSettingsRepository.findById(userB.getId())).isEmpty();
    }

    @Test
    void availabilityPersistsSupports2400ReplacesAndClears() throws Exception {
        List<Map<String, String>> slots = List.of(
                Map.of("dayOfWeek", "MONDAY", "startTime", "18:00", "endTime", "20:00"),
                Map.of("dayOfWeek", "MONDAY", "startTime", "23:00", "endTime", "24:00"),
                Map.of("dayOfWeek", "WEDNESDAY", "startTime", "09:00", "endTime", "11:00")
        );

        mockMvc.perform(put("/api/users/me/availability")
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(slots)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(3)))
                .andExpect(jsonPath("$.data[1].endTime").value("24:00"));

        mockMvc.perform(get("/api/users/me/settings")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hasSavedAvailability").value(true))
                .andExpect(jsonPath("$.data.availability", hasSize(3)));

        // Replace with empty list clears availability
        mockMvc.perform(put("/api/users/me/availability")
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("[]"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(0)));

        mockMvc.perform(get("/api/users/me/settings")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hasSavedAvailability").value(false));
    }

    @Test
    void rejectsInvalidSettingsAndAvailabilityOver8HoursOrOverlap() throws Exception {
        // Out of range Pomodoro
        mockMvc.perform(patch("/api/users/me/settings")
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"pomodoro\":{\"focusMinutes\":150}}"))
                .andExpect(status().isBadRequest());

        // Invalid language
        mockMvc.perform(patch("/api/users/me/settings")
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"languageRegion\":{\"language\":\"fr\"}}"))
                .andExpect(status().isBadRequest());

        // Invalid timezone
        mockMvc.perform(patch("/api/users/me/settings")
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"languageRegion\":{\"timezone\":\"Mars/Olympus\"}}"))
                .andExpect(status().isBadRequest());

        // Overlapping blocks
        List<Map<String, String>> overlap = List.of(
                Map.of("dayOfWeek", "TUESDAY", "startTime", "09:00", "endTime", "11:00"),
                Map.of("dayOfWeek", "TUESDAY", "startTime", "10:00", "endTime", "12:00")
        );
        mockMvc.perform(put("/api/users/me/availability")
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(overlap)))
                .andExpect(status().isBadRequest());

        // More than 8 hours in a single day
        List<Map<String, String>> nineHours = List.of(
                Map.of("dayOfWeek", "THURSDAY", "startTime", "08:00", "endTime", "12:00"),
                Map.of("dayOfWeek", "THURSDAY", "startTime", "13:00", "endTime", "18:00")
        );
        mockMvc.perform(put("/api/users/me/availability")
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(nineHours)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message", containsString("8 hours")));
    }
}
