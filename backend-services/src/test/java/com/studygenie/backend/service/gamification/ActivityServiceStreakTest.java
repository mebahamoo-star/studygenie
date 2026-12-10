package com.studygenie.backend.service.gamification;

import com.studygenie.backend.adapter.inmemory.InMemoryGamificationStore;
import com.studygenie.backend.config.GamificationProperties;
import com.studygenie.backend.controller.v1.GamificationController;
import com.studygenie.backend.dto.gamification.GamificationProfile;
import com.studygenie.backend.dto.gamification.GamificationSyncRequest;
import com.studygenie.backend.entity.Student;
import com.studygenie.backend.enums.ActionType;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.service.gamification.badge.FirstStepBadgeRule;
import com.studygenie.backend.service.gamification.badge.StreakBadgeRule;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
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
                ActionType.PLAN_TASK_COMPLETED.name(), 30,
                ActionType.POMODORO_COMPLETED.name(), 250
        ));

        currentInstant = new AtomicReference<>(Instant.parse("2026-12-10T10:00:00Z"));
        Clock mutableClock = new Clock() {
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
        Student ammanStudent = Student.builder()
                .id(1L)
                .fullName("Amman Student")
                .email("amman@mutah.edu.jo")
                .timezone("Asia/Amman")
                .build();
        when(studentRepository.findById(1L)).thenReturn(Optional.of(ammanStudent));

        LevelCalculator levelCalculator = new LevelCalculator();
        activityService = new ActivityService(
                store,
                props,
                levelCalculator,
                List.of(new FirstStepBadgeRule(), new StreakBadgeRule(props)),
                mutableClock,
                studentRepository
        );
        controller = new GamificationController(store, event -> {}, levelCalculator, activityService);
    }

    @Test
    void firstActivitySameDayRepeatConsecutiveDayAndTwoDayGapReset() {
        // Day 1: first activity -> streak = 1, studiedToday = true, streakAtRisk = false
        GamificationProfile p1 = activityService.recordActivity(1L, ActionType.PLAN_TASK_COMPLETED, "evt-1", 1, null);
        assertEquals(1, p1.currentStreakDays());
        assertEquals(15, p1.currentXp());
        assertTrue(p1.studiedToday());
        assertFalse(p1.streakAtRisk());

        // Same day repeat -> streak unchanged, XP capped at 30
        GamificationProfile p1Repeat = activityService.recordActivity(1L, ActionType.PLAN_TASK_COMPLETED, "evt-2", 1, null);
        assertEquals(1, p1Repeat.currentStreakDays());
        assertEquals(30, p1Repeat.currentXp());
        GamificationProfile p1Cap = activityService.recordActivity(1L, ActionType.PLAN_TASK_COMPLETED, "evt-3", 1, null);
        assertEquals(30, p1Cap.currentXp());

        // Day 2: consecutive day -> streak = 2
        currentInstant.set(Instant.parse("2026-12-11T10:00:00Z"));
        GamificationProfile p2 = activityService.recordActivity(1L, ActionType.POMODORO_COMPLETED, "evt-4", 1, null);
        assertEquals(2, p2.currentStreakDays());
        assertEquals(55, p2.currentXp());
        assertTrue(p2.studiedToday());
        assertFalse(p2.streakAtRisk());

        // 2-day gap (Dec 13, missed Dec 12) -> resets to 1 on activity
        currentInstant.set(Instant.parse("2026-12-13T10:00:00Z"));
        GamificationProfile p4 = activityService.recordActivity(1L, ActionType.PRACTICE_LOGGED, "evt-5", 1, null);
        assertEquals(1, p4.currentStreakDays());
        assertEquals(2, p4.longestStreakDays());
    }

    @Test
    void asiaAmmanMidnightBoundaryVsUtc_0030LocalCountsForNewLocalDay() {
        // Asia/Amman is UTC+3 in Dec 2026 (permanent UTC+3).
        // 2026-12-10T20:30:00Z == 2026-12-10 23:30 Asia/Amman (Dec 10)
        currentInstant.set(Instant.parse("2026-12-10T20:30:00Z"));
        GamificationProfile dec10 = activityService.recordActivity(1L, ActionType.QUIZ_ATTEMPTED, "amman-1", 1, null);
        assertEquals(LocalDate.of(2026, 12, 10), dec10.lastActiveDate());
        assertEquals(1, dec10.currentStreakDays());

        // 2026-12-10T21:30:00Z == 2026-12-11 00:30 Asia/Amman (new local day Dec 11, even though UTC is still Dec 10!)
        currentInstant.set(Instant.parse("2026-12-10T21:30:00Z"));
        GamificationProfile dec11 = activityService.recordActivity(1L, ActionType.QUIZ_ATTEMPTED, "amman-2", 1, null);
        assertEquals(LocalDate.of(2026, 12, 11), dec11.lastActiveDate());
        assertEquals(2, dec11.currentStreakDays());
    }

    @Test
    void effectiveStreakOnRead_returnsAtRiskYesterdayAndZeroAfterMissedDay() {
        currentInstant.set(Instant.parse("2026-12-10T10:00:00Z"));
        activityService.recordActivity(1L, ActionType.TOPIC_COMPLETED, "read-1", 1, null);

        // Next day before studying: streak = 1, studiedToday = false, streakAtRisk = true
        currentInstant.set(Instant.parse("2026-12-11T10:00:00Z"));
        GamificationProfile nextDay = activityService.getProfile(1L);
        assertEquals(1, nextDay.currentStreakDays());
        assertFalse(nextDay.studiedToday());
        assertTrue(nextDay.streakAtRisk());

        // Missed Dec 11 -> on Dec 12 getProfile returns 0 without needing an action
        currentInstant.set(Instant.parse("2026-12-12T10:00:00Z"));
        GamificationProfile missed = activityService.getProfile(1L);
        assertEquals(0, missed.currentStreakDays());
        assertFalse(missed.studiedToday());
        assertFalse(missed.streakAtRisk());
    }

    @Test
    void idempotentDuplicateEventDoesNotDoubleAwardOrIncrement() {
        GamificationProfile first = activityService.recordActivity(1L, ActionType.QUIZ_PASSED, "dup-1", 1, null);
        assertEquals(50, first.currentXp());
        assertEquals(1, first.currentStreakDays());

        currentInstant.set(Instant.parse("2026-12-11T10:00:00Z"));
        GamificationProfile dup = activityService.recordActivity(1L, ActionType.QUIZ_PASSED, "dup-1", 1, null);
        assertEquals(50, dup.currentXp());
        assertEquals(1, dup.currentStreakDays());
    }

    @Test
    void everyActionTypeUpdatesStreak() {
        ActionType[] allActions = ActionType.values();
        for (int i = 0; i < allActions.length; i++) {
            currentInstant.set(Instant.parse("2026-12-01T10:00:00Z").plus(Duration.ofDays(i)));
            GamificationProfile p = activityService.recordActivity(1L, allActions[i], "all-" + i, 1, null);
            assertEquals(i + 1, p.currentStreakDays(), "ActionType " + allActions[i] + " should increment streak");
        }
    }

    @Test
    void syncEndpointCannotForgeStreak() {
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken("1", "n/a", List.of())
        );
        try {
            var res = controller.syncProgress(new GamificationSyncRequest(50, 999));
            GamificationProfile profile = res.getBody().getData();
            assertEquals(0, profile.currentStreakDays());
            assertEquals(50, profile.currentXp());
        } finally {
            SecurityContextHolder.clearContext();
        }
    }
}
