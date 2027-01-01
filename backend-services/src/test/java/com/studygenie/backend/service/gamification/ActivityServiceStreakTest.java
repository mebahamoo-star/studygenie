package com.studygenie.backend.service.gamification;

import com.studygenie.backend.adapter.inmemory.InMemoryGamificationStore;
import com.studygenie.backend.config.GamificationProperties;
import com.studygenie.backend.controller.v1.GamificationController;
import com.studygenie.backend.dto.gamification.GamificationProfile;
import com.studygenie.backend.dto.gamification.GamificationSyncRequest;
import com.studygenie.backend.entity.Student;
import com.studygenie.backend.enums.ActionType;
import com.studygenie.backend.enums.StreakState;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.service.gamification.badge.FirstStepBadgeRule;
import com.studygenie.backend.service.gamification.badge.StreakBadgeRule;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.time.*;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ActivityServiceStreakTest {

    private InMemoryGamificationStore store;
    private GamificationProperties props;
    private StudentRepository studentRepository;
    private ActivityService activityService;
    private GamificationController controller;
    private AtomicReference<Instant> currentInstant;

    @BeforeEach
    void setUp() {
        store = new InMemoryGamificationStore();
        props = new GamificationProperties();
        props.setDefaultTimezone("Asia/Amman");
        props.setStreakMaxGapDays(2);
        props.setStreakHourglassWindowHours(4);
        props.setStreakBadgeThresholdDays(3);
        props.setXpPerAction(Map.of(
                ActionType.QUIZ_PASSED.name(), 50,
                ActionType.QUIZ_ATTEMPTED.name(), 0,
                ActionType.FLASHCARDS_REVIEWED.name(), 20,
                ActionType.SYLLABUS_UPLOADED.name(), 100,
                ActionType.PLAN_TASK_COMPLETED.name(), 15,
                ActionType.TOPIC_COMPLETED.name(), 15,
                ActionType.PRACTICE_LOGGED.name(), 15,
                ActionType.POMODORO_COMPLETED.name(), 25,
                ActionType.DAILY_LOGIN.name(), 0
        ));
        props.setDailyCapPerAction(Map.of(
                ActionType.QUIZ_PASSED.name(), 500,
                ActionType.PLAN_TASK_COMPLETED.name(), 15,
                ActionType.POMODORO_COMPLETED.name(), 250
        ));

        currentInstant = new AtomicReference<>(Instant.parse("2026-12-10T10:00:00Z"));
        Clock fixedMutableClock = new Clock() {
            @Override
            public ZoneId getZone() {
                return ZoneOffset.UTC;
            }

            @Override
            public Clock withZone(ZoneId zone) {
                return Clock.fixed(currentInstant.get(), zone);
            }

            @Override
            public Instant instant() {
                return currentInstant.get();
            }
        };

        studentRepository = mock(StudentRepository.class);
        setUserTimezone("Asia/Amman");

        LevelCalculator levelCalculator = new LevelCalculator();
        activityService = new ActivityService(
                store,
                props,
                levelCalculator,
                List.of(new FirstStepBadgeRule(), new StreakBadgeRule(props)),
                fixedMutableClock,
                studentRepository
        );
        controller = new GamificationController(store, event -> {}, levelCalculator, activityService);
    }

    private void setUserTimezone(String tz) {
        Student student = Student.builder()
                .id(1L)
                .fullName("Test Student")
                .email("student@mutah.edu.jo")
                .timezone(tz)
                .build();
        when(studentRepository.findById(1L)).thenReturn(Optional.of(student));
    }

    private Instant localInstant(String tz, int year, int month, int day, int hour, int minute, int second) {
        return ZonedDateTime.of(year, month, day, hour, minute, second, 0, ZoneId.of(tz)).toInstant();
    }

    @ParameterizedTest
    @ValueSource(strings = {"Asia/Amman", "UTC"})
    void correction3_deadlineAndHourglassWindowBoundaries(String tz) {
        setUserTimezone(tz);
        // L = Dec 10 10:00 local -> studiedToday=true, NORMAL, expiresAt=null
        currentInstant.set(localInstant(tz, 2026, 12, 10, 10, 0, 0));
        GamificationProfile dayL = activityService.recordActivity(1L, ActionType.PLAN_TASK_COMPLETED, "d0", 1, null);
        assertEquals(1, dayL.currentStreakDays());
        assertEquals(StreakState.NORMAL, dayL.streakState());
        assertTrue(dayL.studiedToday());
        assertNull(dayL.expiresAt());

        Instant expectedDeadline = LocalDate.of(2026, 12, 13).atStartOfDay(ZoneId.of(tz)).toInstant();

        // L+1 at 23:00 -> NORMAL (not hourglass), expiresAt = end of L+2
        currentInstant.set(localInstant(tz, 2026, 12, 11, 23, 0, 0));
        GamificationProfile lPlus1 = activityService.getProfile(1L);
        assertEquals(1, lPlus1.currentStreakDays());
        assertEquals(StreakState.NORMAL, lPlus1.streakState());
        assertFalse(lPlus1.studiedToday());
        assertEquals(expectedDeadline, lPlus1.expiresAt());

        // L+2 at 10:00 -> NORMAL (still > 4h from deadline)
        currentInstant.set(localInstant(tz, 2026, 12, 12, 10, 0, 0));
        GamificationProfile lPlus2Morning = activityService.getProfile(1L);
        assertEquals(StreakState.NORMAL, lPlus2Morning.streakState());
        assertEquals(expectedDeadline, lPlus2Morning.expiresAt());

        // L+2 at 20:30 with window=4 -> HOURGLASS (3h30m left)
        currentInstant.set(localInstant(tz, 2026, 12, 12, 20, 30, 0));
        GamificationProfile lPlus2Evening = activityService.getProfile(1L);
        assertEquals(1, lPlus2Evening.currentStreakDays());
        assertEquals(StreakState.HOURGLASS, lPlus2Evening.streakState());
        assertTrue(lPlus2Evening.streakAtRisk());
        assertEquals(expectedDeadline, lPlus2Evening.expiresAt());

        // L+2 at 23:59:59 -> HOURGLASS (1s left)
        currentInstant.set(localInstant(tz, 2026, 12, 12, 23, 59, 59));
        GamificationProfile lPlus2LastSecond = activityService.getProfile(1L);
        assertEquals(StreakState.HOURGLASS, lPlus2LastSecond.streakState());
        assertEquals(1, lPlus2LastSecond.currentStreakDays());

        // L+3 at 00:00:01 -> LOST with current = 0, expiresAt = null
        currentInstant.set(localInstant(tz, 2026, 12, 13, 0, 0, 1));
        GamificationProfile lPlus3Lost = activityService.getProfile(1L);
        assertEquals(0, lPlus3Lost.currentStreakDays());
        assertEquals(1, lPlus3Lost.longestStreakDays());
        assertEquals(StreakState.LOST, lPlus3Lost.streakState());
        assertNull(lPlus3Lost.expiresAt());
    }

    @Test
    void studyingInsideHourglassWindowSavesStreakAndSuppressesHourglass() {
        setUserTimezone("Asia/Amman");
        currentInstant.set(localInstant("Asia/Amman", 2026, 12, 10, 10, 0, 0));
        activityService.recordActivity(1L, ActionType.PLAN_TASK_COMPLETED, "hg-1", 1, null);

        // Enter hourglass on L+2 at 20:30
        currentInstant.set(localInstant("Asia/Amman", 2026, 12, 12, 20, 30, 0));
        assertEquals(StreakState.HOURGLASS, activityService.getProfile(1L).streakState());

        // Study inside the window -> NORMAL, +1 (streak=2), studiedToday=true, expiresAt=null
        GamificationProfile saved = activityService.recordActivity(1L, ActionType.POMODORO_COMPLETED, "hg-2", 1, null);
        assertEquals(2, saved.currentStreakDays());
        assertEquals(2, saved.longestStreakDays());
        assertEquals(StreakState.NORMAL, saved.streakState());
        assertTrue(saved.studiedToday());
        assertFalse(saved.streakAtRisk());
        assertNull(saved.expiresAt());

        // Reading again at L+2 23:59:59 still stays NORMAL because studiedToday on L+2
        currentInstant.set(localInstant("Asia/Amman", 2026, 12, 12, 23, 59, 59));
        GamificationProfile stillNormal = activityService.getProfile(1L);
        assertEquals(StreakState.NORMAL, stillNormal.streakState());
        assertTrue(stillNormal.studiedToday());
        assertNull(stillNormal.expiresAt());
    }

    @Test
    void hourglassWindowConfigChange() {
        setUserTimezone("Asia/Amman");
        props.setStreakHourglassWindowHours(12);

        currentInstant.set(localInstant("Asia/Amman", 2026, 12, 10, 10, 0, 0));
        activityService.recordActivity(1L, ActionType.TOPIC_COMPLETED, "win-1", 1, null);

        // L+2 at 13:00 (11 hours before midnight) -> HOURGLASS when window=12
        currentInstant.set(localInstant("Asia/Amman", 2026, 12, 12, 13, 0, 0));
        assertEquals(StreakState.HOURGLASS, activityService.getProfile(1L).streakState());
    }

    @Test
    void asiaAmmanMidnightBoundaryVsUtc_0030LocalCountsForNewLocalDay() {
        setUserTimezone("Asia/Amman");
        // 2026-12-10T20:30:00Z == 2026-12-10 23:30 Asia/Amman
        currentInstant.set(Instant.parse("2026-12-10T20:30:00Z"));
        GamificationProfile dec10 = activityService.recordActivity(1L, ActionType.QUIZ_ATTEMPTED, "amman-1", 1, null);
        assertEquals(LocalDate.of(2026, 12, 10), dec10.lastStudyDate());
        assertEquals(1, dec10.currentStreakDays());

        // 2026-12-10T21:30:00Z == 2026-12-11 00:30 Asia/Amman (new local day!)
        currentInstant.set(Instant.parse("2026-12-10T21:30:00Z"));
        GamificationProfile dec11 = activityService.recordActivity(1L, ActionType.QUIZ_ATTEMPTED, "amman-2", 1, null);
        assertEquals(LocalDate.of(2026, 12, 11), dec11.lastStudyDate());
        assertEquals(2, dec11.currentStreakDays());
    }

    @Test
    void twoConsecutiveGapsOf2_gap3ResetPreservesLongest_zeroXpAndCapCount_andAntiForgeSync() {
        currentInstant.set(localInstant("Asia/Amman", 2026, 12, 1, 10, 0, 0));
        activityService.recordActivity(1L, ActionType.PLAN_TASK_COMPLETED, "z1", 1, null);

        // Same-day repeat (XP capped) counts once
        GamificationProfile sameDay = activityService.recordActivity(1L, ActionType.PLAN_TASK_COMPLETED, "z2", 1, null);
        assertEquals(15, sameDay.currentXp());
        assertEquals(1, sameDay.currentStreakDays());

        // Two consecutive gaps of 2 (Dec 3 and Dec 5) with 0-XP actions
        currentInstant.set(localInstant("Asia/Amman", 2026, 12, 3, 10, 0, 0));
        assertEquals(2, activityService.recordActivity(1L, ActionType.QUIZ_ATTEMPTED, "z3", 1, null).currentStreakDays());

        currentInstant.set(localInstant("Asia/Amman", 2026, 12, 5, 10, 0, 0));
        GamificationProfile chain3 = activityService.recordActivity(1L, ActionType.DAILY_LOGIN, "z4", 1, null);
        assertEquals(3, chain3.currentStreakDays());
        assertEquals(3, chain3.longestStreakDays());

        // Gap of 3 (Dec 8) -> LOST (0 on read), restarting gives 1 while preserving longest = 3
        currentInstant.set(localInstant("Asia/Amman", 2026, 12, 8, 10, 0, 0));
        assertEquals(StreakState.LOST, activityService.getProfile(1L).streakState());
        assertEquals(0, activityService.getProfile(1L).currentStreakDays());

        GamificationProfile restarted = activityService.recordActivity(1L, ActionType.PRACTICE_LOGGED, "z5", 1, null);
        assertEquals(1, restarted.currentStreakDays());
        assertEquals(3, restarted.longestStreakDays());

        // Anti-forge sync
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken("9", "n/a", List.of())
        );
        try {
            var res = controller.syncProgress(new GamificationSyncRequest(50, 999));
            assertEquals(0, res.getBody().getData().currentStreakDays());
            assertEquals(50, res.getBody().getData().currentXp());
        } finally {
            SecurityContextHolder.clearContext();
        }
    }
}
