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

    @ParameterizedTest
    @ValueSource(strings = {"Asia/Amman", "UTC"})
    void gap0_1_2_3_statesAndDaysUntilLost(String tz) {
        setUserTimezone(tz);
        currentInstant.set(Instant.parse("2026-12-10T10:00:00Z"));

        GamificationProfile gap0 = activityService.recordActivity(1L, ActionType.PLAN_TASK_COMPLETED, "g0", 1, null);
        assertEquals(1, gap0.currentStreakDays());
        assertEquals(StreakState.NORMAL, gap0.streakState());
        assertTrue(gap0.studiedToday());
        assertEquals(2, gap0.daysUntilLost());
        assertEquals(LocalDate.of(2026, 12, 10), gap0.lastStudyDate());

        // gap 1: Dec 11 -> NORMAL, not studiedToday, 1 day left before hourglass
        currentInstant.set(Instant.parse("2026-12-11T10:00:00Z"));
        GamificationProfile gap1 = activityService.getProfile(1L);
        assertEquals(1, gap1.currentStreakDays());
        assertEquals(StreakState.NORMAL, gap1.streakState());
        assertFalse(gap1.studiedToday());
        assertEquals(1, gap1.daysUntilLost());

        // gap 2: Dec 12 (missed 1 full day Dec 11) -> HOURGLASS, studying today saves it
        currentInstant.set(Instant.parse("2026-12-12T10:00:00Z"));
        GamificationProfile gap2 = activityService.getProfile(1L);
        assertEquals(1, gap2.currentStreakDays());
        assertEquals(StreakState.HOURGLASS, gap2.streakState());
        assertTrue(gap2.streakAtRisk());
        assertFalse(gap2.studiedToday());
        assertEquals(0, gap2.daysUntilLost());

        // gap 3: Dec 13 (missed 2 full days) -> LOST, current = 0, longest preserved = 1
        currentInstant.set(Instant.parse("2026-12-13T10:00:00Z"));
        GamificationProfile gap3 = activityService.getProfile(1L);
        assertEquals(0, gap3.currentStreakDays());
        assertEquals(1, gap3.longestStreakDays());
        assertEquals(StreakState.LOST, gap3.streakState());
        assertFalse(gap3.studiedToday());
        assertEquals(0, gap3.daysUntilLost());
    }

    @Test
    void studyAfterGap2ContinuesStreakByPlus1WithoutCountingMissedDay_andTwoConsecutiveGapsOf2() {
        // Dec 10
        currentInstant.set(Instant.parse("2026-12-10T10:00:00Z"));
        activityService.recordActivity(1L, ActionType.PLAN_TASK_COMPLETED, "c1", 1, null);

        // Miss Dec 11; study Dec 12 (gap = 2) -> streak = 2 (missed day NOT counted), state NORMAL
        currentInstant.set(Instant.parse("2026-12-12T10:00:00Z"));
        GamificationProfile day12 = activityService.recordActivity(1L, ActionType.POMODORO_COMPLETED, "c2", 1, null);
        assertEquals(2, day12.currentStreakDays());
        assertEquals(2, day12.longestStreakDays());
        assertEquals(StreakState.NORMAL, day12.streakState());
        assertTrue(day12.studiedToday());

        // Miss Dec 13; study Dec 14 (second consecutive gap of 2) -> streak = 3
        currentInstant.set(Instant.parse("2026-12-14T10:00:00Z"));
        GamificationProfile day14 = activityService.recordActivity(1L, ActionType.PRACTICE_LOGGED, "c3", 1, null);
        assertEquals(3, day14.currentStreakDays());
        assertEquals(3, day14.longestStreakDays());
        assertEquals(StreakState.NORMAL, day14.streakState());
    }

    @Test
    void gap3ResetsTo0AndStartsNewChainAt1_preservingLongestStreak() {
        // Build a 3-day chain: Dec 1, 2, 3
        for (int i = 0; i < 3; i++) {
            currentInstant.set(Instant.parse("2026-12-01T10:00:00Z").plus(Duration.ofDays(i)));
            activityService.recordActivity(1L, ActionType.TOPIC_COMPLETED, "build-" + i, 1, null);
        }
        assertEquals(3, activityService.getProfile(1L).longestStreakDays());

        // Gap = 3 (Dec 6) -> LOST (0 on read)
        currentInstant.set(Instant.parse("2026-12-06T10:00:00Z"));
        GamificationProfile lost = activityService.getProfile(1L);
        assertEquals(0, lost.currentStreakDays());
        assertEquals(3, lost.longestStreakDays());
        assertEquals(StreakState.LOST, lost.streakState());

        // Studying on Dec 6 starts a new chain at 1 while preserving longest = 3
        GamificationProfile restarted = activityService.recordActivity(1L, ActionType.DAILY_LOGIN, "restart-1", 1, null);
        assertEquals(1, restarted.currentStreakDays());
        assertEquals(3, restarted.longestStreakDays());
        assertEquals(StreakState.NORMAL, restarted.streakState());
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
    void zeroXpAndXpCappedActivityStillCountAndSameDayRepeatsCountOnce() {
        // Day 1: PLAN_TASK_COMPLETED hits daily cap (15)
        currentInstant.set(Instant.parse("2026-12-10T09:00:00Z"));
        GamificationProfile p1 = activityService.recordActivity(1L, ActionType.PLAN_TASK_COMPLETED, "cap-1", 1, null);
        assertEquals(15, p1.currentXp());
        assertEquals(1, p1.currentStreakDays());

        // Same-day repeat counts once for streak
        GamificationProfile p1Dup = activityService.recordActivity(1L, ActionType.PLAN_TASK_COMPLETED, "cap-2", 1, null);
        assertEquals(15, p1Dup.currentXp());
        assertEquals(1, p1Dup.currentStreakDays());

        // Day 2: 0-XP action (QUIZ_ATTEMPTED) still increments streak to 2
        currentInstant.set(Instant.parse("2026-12-11T09:00:00Z"));
        GamificationProfile p2 = activityService.recordActivity(1L, ActionType.QUIZ_ATTEMPTED, "zero-xp-day2", 1, null);
        assertEquals(15, p2.currentXp());
        assertEquals(2, p2.currentStreakDays());
        assertTrue(p2.studiedToday());
    }

    @Test
    void configValueChangesTolerance() {
        // Strict tolerance: maxGapDays = 1 (no missed days forgiven)
        props.setStreakMaxGapDays(1);
        currentInstant.set(Instant.parse("2026-12-10T10:00:00Z"));
        activityService.recordActivity(1L, ActionType.TOPIC_COMPLETED, "cfg-1", 1, null);

        // gap = 1 -> NORMAL
        currentInstant.set(Instant.parse("2026-12-11T10:00:00Z"));
        assertEquals(StreakState.NORMAL, activityService.getProfile(1L).streakState());

        // gap = 2 -> LOST when maxGapDays = 1
        currentInstant.set(Instant.parse("2026-12-12T10:00:00Z"));
        GamificationProfile lost = activityService.getProfile(1L);
        assertEquals(0, lost.currentStreakDays());
        assertEquals(StreakState.LOST, lost.streakState());
    }

    @Test
    void idempotentDuplicateEventAndEveryActionTypeAndAntiForgeSync() {
        GamificationProfile first = activityService.recordActivity(1L, ActionType.QUIZ_PASSED, "dup-1", 1, null);
        assertEquals(50, first.currentXp());
        assertEquals(1, first.currentStreakDays());

        currentInstant.set(Instant.parse("2026-12-11T10:00:00Z"));
        GamificationProfile dup = activityService.recordActivity(1L, ActionType.QUIZ_PASSED, "dup-1", 1, null);
        assertEquals(50, dup.currentXp());
        assertEquals(1, dup.currentStreakDays());

        ActionType[] allActions = ActionType.values();
        for (int i = 0; i < allActions.length; i++) {
            currentInstant.set(Instant.parse("2026-12-20T10:00:00Z").plus(Duration.ofDays(i)));
            GamificationProfile p = activityService.recordActivity(2L, allActions[i], "all-" + i, 1, null);
            assertEquals(i + 1, p.currentStreakDays(), "ActionType " + allActions[i] + " should increment streak");
        }

        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken("3", "n/a", List.of())
        );
        try {
            var res = controller.syncProgress(new GamificationSyncRequest(50, 999));
            GamificationProfile profile = res.getBody().getData();
            assertEquals(0, profile.currentStreakDays());
            assertEquals(StreakState.NONE, profile.streakState());
            assertEquals(50, profile.currentXp());
        } finally {
            SecurityContextHolder.clearContext();
        }
    }
}
