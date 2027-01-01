package com.studygenie.backend;

import com.studygenie.backend.adapter.jpa.JpaGamificationStore;
import com.studygenie.backend.dto.auth.AuthResponse;
import com.studygenie.backend.dto.auth.LoginRequest;
import com.studygenie.backend.dto.auth.RefreshRequest;
import com.studygenie.backend.dto.gamification.GamificationProfile;
import com.studygenie.backend.entity.Student;
import com.studygenie.backend.entity.StudyDay;
import com.studygenie.backend.entity.enums.AccountStatus;
import com.studygenie.backend.enums.ActionType;
import com.studygenie.backend.repository.PointsLedgerRepository;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.repository.StudyDayRepository;
import com.studygenie.backend.service.auth.AuthService;
import com.studygenie.backend.service.gamification.ActivityService;
import com.studygenie.backend.service.port.GamificationStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;

@SpringBootTest
@TestPropertySource(properties = {
        "jwt.secret=this-is-a-very-long-dummy-jwt-secret-for-testing-purposes-12345",
        "internal.service-token=dummy-token",
        "spring.datasource.url=jdbc:h2:mem:streakpersistdb;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "studygenie.gamification.streak-max-gap-days=2"
})
@ActiveProfiles("test")
public class StreakPersistenceIntegrationTest {

    private static final AtomicReference<Instant> CURRENT_INSTANT =
            new AtomicReference<>(Instant.parse("2026-12-10T10:00:00Z"));

    @TestConfiguration
    static class MutableClockConfig {
        @Bean
        @Primary
        public Clock mutableClock() {
            return new Clock() {
                @Override
                public ZoneId getZone() {
                    return ZoneOffset.UTC;
                }

                @Override
                public Clock withZone(ZoneId zone) {
                    Clock fixed = Clock.fixed(CURRENT_INSTANT.get(), zone);
                    return fixed;
                }

                @Override
                public Instant instant() {
                    return CURRENT_INSTANT.get();
                }
            };
        }
    }

    @Autowired private AuthService authService;
    @Autowired private ActivityService activityService;
    @Autowired private StudentRepository studentRepository;
    @Autowired private StudyDayRepository studyDayRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private GamificationStore gamificationStore;

    @SpyBean
    private PointsLedgerRepository pointsLedgerRepository;

    @BeforeEach
    void setup() {
        CURRENT_INSTANT.set(Instant.parse("2026-12-10T10:00:00Z"));
        reset(pointsLedgerRepository);
    }

    private Student createVerifiedStudent(String prefix, String timezone) {
        Student student = new Student();
        student.setFullName("Streak Student");
        student.setEmail(prefix + "-" + System.nanoTime() + "@test.com");
        student.setPassword(passwordEncoder.encode("Password123!"));
        student.setStatus(AccountStatus.ACTIVE);
        student.setEmailVerified(true);
        student.setTimezone(timezone);
        return studentRepository.save(student);
    }

    @Test
    void passwordLoginInsertsOneStudyDayAndSameDayLoginOrRefreshAddsNone() {
        assertNotNull(ReflectionTestUtils.getField(authService, "activityService"),
                "ActivityService must be injected into AuthService");
        assertTrue(gamificationStore instanceof JpaGamificationStore, "Must use JpaGamificationStore");

        Student student = createVerifiedStudent("login-same-day", "Asia/Amman");

        AuthResponse firstLogin = authService.login(
                new LoginRequest(student.getEmail(), "Password123!", false, "Asia/Amman"),
                "127.0.0.1"
        );
        assertEquals(1, studyDayRepository.findByStudentIdOrderByStudyDateAsc(student.getId()).size());

        // Second password login same day adds no extra study_days row
        authService.login(
                new LoginRequest(student.getEmail(), "Password123!", false, "Asia/Amman"),
                "127.0.0.1"
        );
        assertEquals(1, studyDayRepository.findByStudentIdOrderByStudyDateAsc(student.getId()).size());

        // Refresh on same day adds no extra study_days row
        AuthResponse refreshed = authService.refresh(new RefreshRequest(firstLogin.refreshToken()));
        assertNotNull(refreshed.accessToken());
        assertEquals(1, studyDayRepository.findByStudentIdOrderByStudyDateAsc(student.getId()).size());
    }

    @Test
    void refreshAcrossThreeConsecutiveDaysGivesStreakThreeAndGapBeyondMaxResets() {
        Student student = createVerifiedStudent("refresh-streak", "Asia/Amman");

        // Day 1: 2026-12-10
        AuthResponse loginRes = authService.login(
                new LoginRequest(student.getEmail(), "Password123!", false, "Asia/Amman"),
                "127.0.0.1"
        );

        // Day 2: 2026-12-11 via refresh
        CURRENT_INSTANT.set(Instant.parse("2026-12-11T10:00:00Z"));
        AuthResponse refreshDay2 = authService.refresh(new RefreshRequest(loginRes.refreshToken()));

        // Day 3: 2026-12-12 via refresh
        CURRENT_INSTANT.set(Instant.parse("2026-12-12T10:00:00Z"));
        AuthResponse refreshDay3 = authService.refresh(new RefreshRequest(refreshDay2.refreshToken()));

        List<StudyDay> days = studyDayRepository.findByStudentIdOrderByStudyDateAsc(student.getId());
        assertEquals(3, days.size());
        GamificationProfile profileDay3 = activityService.getProfile(student.getId());
        assertEquals(3, profileDay3.currentStreakDays());

        // Gap beyond max-gap-days=2 (last study 2026-12-12 -> 2026-12-15 is 3-day gap) resets streak
        CURRENT_INSTANT.set(Instant.parse("2026-12-15T10:00:00Z"));
        GamificationProfile expiredProfile = activityService.getProfile(student.getId());
        assertEquals(0, expiredProfile.currentStreakDays());

        // New refresh starts streak back at 1
        authService.refresh(new RefreshRequest(refreshDay3.refreshToken()));
        GamificationProfile restarted = activityService.getProfile(student.getId());
        assertEquals(1, restarted.currentStreakDays());
    }

    @Test
    void forcedPointsLedgerFailureStillKeepsStudyDaysRow() {
        Student student = createVerifiedStudent("ledger-fail", "Asia/Amman");

        doThrow(new RuntimeException("Simulated PointsLedger DB failure"))
                .when(pointsLedgerRepository).save(any());

        assertThrows(RuntimeException.class, () ->
                activityService.recordActivity(
                        student.getId(),
                        ActionType.POMODORO_COMPLETED,
                        "evt-ledger-fail-" + System.nanoTime(),
                        1,
                        null
                )
        );

        List<StudyDay> days = studyDayRepository.findByStudentIdOrderByStudyDateAsc(student.getId());
        assertEquals(1, days.size(), "study_days row must persist even if PointsLedger fails");
        assertEquals(LocalDate.of(2026, 12, 10), days.get(0).getStudyDate());
    }

    @Test
    void invalidTimezoneDoesNotBreakLoginAndKeepsStoredTimezone() {
        Student student = createVerifiedStudent("bad-tz", "Asia/Amman");

        AuthResponse res = authService.login(
                new LoginRequest(student.getEmail(), "Password123!", false, "Invalid/Timezone_Name"),
                "127.0.0.1"
        );
        assertNotNull(res.accessToken());

        Student reloaded = studentRepository.findById(student.getId()).orElseThrow();
        assertEquals("Asia/Amman", reloaded.getTimezone());
        assertEquals(1, studyDayRepository.findByStudentIdOrderByStudyDateAsc(student.getId()).size());
    }

    @Test
    void asiaAmmanMidnightBoundaryRecordsDistinctLocalDates() {
        Student student = createVerifiedStudent("amman-midnight", "Asia/Amman");

        // 2026-12-10T20:59:59Z == 2026-12-10 23:59:59 in Asia/Amman (UTC+3)
        CURRENT_INSTANT.set(Instant.parse("2026-12-10T20:59:59Z"));
        AuthResponse loginRes = authService.login(
                new LoginRequest(student.getEmail(), "Password123!", false, "Asia/Amman"),
                "127.0.0.1"
        );

        // 2026-12-10T21:00:01Z == 2026-12-11 00:00:01 in Asia/Amman (UTC+3)
        CURRENT_INSTANT.set(Instant.parse("2026-12-10T21:00:01Z"));
        authService.refresh(new RefreshRequest(loginRes.refreshToken()));

        List<StudyDay> days = studyDayRepository.findByStudentIdOrderByStudyDateAsc(student.getId());
        assertEquals(2, days.size());
        assertEquals(LocalDate.of(2026, 12, 10), days.get(0).getStudyDate());
        assertEquals(LocalDate.of(2026, 12, 11), days.get(1).getStudyDate());
        assertEquals(2, activityService.getProfile(student.getId()).currentStreakDays());
    }
}
