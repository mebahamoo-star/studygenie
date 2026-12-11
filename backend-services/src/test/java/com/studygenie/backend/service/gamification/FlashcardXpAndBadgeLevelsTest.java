package com.studygenie.backend.service.gamification;

import com.studygenie.backend.adapter.inmemory.InMemoryCardScheduleStore;
import com.studygenie.backend.adapter.inmemory.InMemoryGamificationStore;
import com.studygenie.backend.adapter.inmemory.InMemoryStudyKitStore;
import com.studygenie.backend.adapter.inmemory.InMemorySubmissionLog;
import com.studygenie.backend.config.GamificationProperties;
import com.studygenie.backend.config.StudyLogicProperties;
import com.studygenie.backend.dto.gamification.BadgeCategoryProgress;
import com.studygenie.backend.dto.gamification.GamificationProfile;
import com.studygenie.backend.dto.study.ReviewRequest;
import com.studygenie.backend.dto.study.ReviewResponse;
import com.studygenie.backend.dto.study.StoredFlashcard;
import com.studygenie.backend.dto.study.StoredStudyKit;
import com.studygenie.backend.dto.study.StoredTopicKit;
import com.studygenie.backend.enums.ActionType;
import com.studygenie.backend.enums.ReviewRating;
import com.studygenie.backend.service.gamification.badge.FirstStepBadgeRule;
import com.studygenie.backend.service.gamification.badge.ProgressiveBadgeRule;
import com.studygenie.backend.service.gamification.badge.StreakBadgeRule;
import com.studygenie.backend.service.study.StudySessionService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

class FlashcardXpAndBadgeLevelsTest {

    private InMemoryGamificationStore gamificationStore;
    private ActivityService activityService;
    private StudySessionService studySessionService;
    private InMemoryStudyKitStore kitStore;
    private Clock clock;

    @BeforeEach
    void setUp() {
        clock = Clock.fixed(Instant.parse("2026-12-11T12:00:00Z"), ZoneOffset.UTC);
        gamificationStore = new InMemoryGamificationStore();

        GamificationProperties gProps = new GamificationProperties();
        gProps.setDefaultTimezone("UTC");
        gProps.setStreakBadgeThresholdDays(3);
        gProps.setXpPerAction(Map.of(
                ActionType.QUIZ_PASSED.name(), 50,
                ActionType.QUIZ_ATTEMPTED.name(), 0,
                ActionType.FLASHCARDS_REVIEWED.name(), 15,
                ActionType.SYLLABUS_UPLOADED.name(), 100,
                ActionType.PLAN_TASK_COMPLETED.name(), 15,
                ActionType.POMODORO_COMPLETED.name(), 25
        ));
        gProps.setDailyCapPerAction(Map.of(
                ActionType.FLASHCARDS_REVIEWED.name(), 300,
                ActionType.QUIZ_PASSED.name(), 500
        ));

        activityService = new ActivityService(
                gamificationStore,
                gProps,
                new LevelCalculator(),
                List.of(new FirstStepBadgeRule(), new StreakBadgeRule(gProps), new ProgressiveBadgeRule()),
                clock
        );

        StudyLogicProperties sProps = new StudyLogicProperties();
        kitStore = new InMemoryStudyKitStore(sProps);
        studySessionService = new StudySessionService(
                kitStore,
                new InMemoryCardScheduleStore(),
                new InMemorySubmissionLog(sProps, clock),
                sProps,
                clock,
                event -> {},
                null,
                null,
                null,
                activityService
        );
    }

    @Test
    void flashcardRatingsAwardExactXpOncePerDayAndAllowRetryAfterAgain() {
        String kitId = UUID.randomUUID().toString();
        kitStore.save(new StoredStudyKit(kitId, 1L, List.of(
                new StoredTopicKit("t1", List.of(
                        new StoredFlashcard("c1", "Q1", "A1"),
                        new StoredFlashcard("c2", "Q2", "A2"),
                        new StoredFlashcard("c3", "Q3", "A3"),
                        new StoredFlashcard("c4", "Q4", "A4")
                ), List.of())
        )));

        // EASY = 25 XP
        ReviewResponse easyRes = studySessionService.reviewCards(1L, kitId,
                new ReviewRequest(UUID.randomUUID(), List.of(new ReviewRequest.ReviewItem("c1", ReviewRating.EASY))));
        assertEquals(25, easyRes.xpEarned());

        // Repeat same card same day -> 0 XP
        ReviewResponse repeatRes = studySessionService.reviewCards(1L, kitId,
                new ReviewRequest(UUID.randomUUID(), List.of(new ReviewRequest.ReviewItem("c1", ReviewRating.EASY))));
        assertEquals(0, repeatRes.xpEarned());

        // GOOD = 15 XP
        ReviewResponse goodRes = studySessionService.reviewCards(1L, kitId,
                new ReviewRequest(UUID.randomUUID(), List.of(new ReviewRequest.ReviewItem("c2", ReviewRating.GOOD))));
        assertEquals(15, goodRes.xpEarned());

        // HARD = 5 XP
        ReviewResponse hardRes = studySessionService.reviewCards(1L, kitId,
                new ReviewRequest(UUID.randomUUID(), List.of(new ReviewRequest.ReviewItem("c3", ReviewRating.HARD))));
        assertEquals(5, hardRes.xpEarned());

        // AGAIN = 0 XP, and later rated GOOD -> still earns 15 XP!
        ReviewResponse againRes = studySessionService.reviewCards(1L, kitId,
                new ReviewRequest(UUID.randomUUID(), List.of(new ReviewRequest.ReviewItem("c4", ReviewRating.AGAIN))));
        assertEquals(0, againRes.xpEarned());

        ReviewResponse retryGoodRes = studySessionService.reviewCards(1L, kitId,
                new ReviewRequest(UUID.randomUUID(), List.of(new ReviewRequest.ReviewItem("c4", ReviewRating.GOOD))));
        assertEquals(15, retryGoodRes.xpEarned());

        assertEquals(60, activityService.getProfile(1L).currentXp());
    }

    @Test
    void flashcardDailyLimitCapsAt300XpAndAllowsContinuedStudy() {
        String kitId = UUID.randomUUID().toString();
        List<StoredFlashcard> cards = new ArrayList<>();
        for (int i = 1; i <= 15; i++) {
            cards.add(new StoredFlashcard("card-" + i, "Q" + i, "A" + i));
        }
        kitStore.save(new StoredStudyKit(kitId, 2L, List.of(new StoredTopicKit("t1", cards, List.of()))));

        int totalEarned = 0;
        ReviewResponse last = null;
        for (int i = 1; i <= 15; i++) {
            last = studySessionService.reviewCards(2L, kitId,
                    new ReviewRequest(UUID.randomUUID(), List.of(new ReviewRequest.ReviewItem("card-" + i, ReviewRating.EASY))));
            totalEarned += last.xpEarned();
        }

        assertEquals(300, totalEarned);
        assertNotNull(last);
        assertTrue(last.dailyLimitReached());
        assertEquals(300, last.dailyFlashcardXp());
        assertEquals(300, last.dailyFlashcardXpLimit());
        assertEquals(1, last.reviewed());
        assertEquals(300, activityService.getProfile(2L).currentXp());
    }

    @Test
    void progressiveBadgeLevelsTrackProgressAndStayEarned() {
        // Earn 500 XP via quizzes (10 quizzes * 50 XP = 500 XP -> XP_500 Bronze + QUIZ_10 Silver)
        for (int i = 1; i <= 10; i++) {
            activityService.recordActivity(3L, ActionType.QUIZ_PASSED, "quiz-" + i, 1, null);
        }

        GamificationProfile profile = activityService.getProfile(3L);
        assertEquals(500, profile.currentXp());
        assertTrue(profile.unlockedBadges().stream().anyMatch(b -> b.id().equals("XP_500")));
        assertTrue(profile.unlockedBadges().stream().anyMatch(b -> b.id().equals("QUIZ_1")));
        assertTrue(profile.unlockedBadges().stream().anyMatch(b -> b.id().equals("QUIZ_10")));

        BadgeCategoryProgress xpProg = profile.badgeProgress().stream()
                .filter(p -> p.category().equals("XP"))
                .findFirst()
                .orElseThrow();
        assertEquals(1, xpProg.currentLevel());
        assertEquals("BRONZE", xpProg.currentTier());
        assertEquals(1500, xpProg.nextTarget());
        assertEquals("SILVER", xpProg.nextTier());

        BadgeCategoryProgress quizProg = profile.badgeProgress().stream()
                .filter(p -> p.category().equals("QUIZ"))
                .findFirst()
                .orElseThrow();
        assertEquals(2, quizProg.currentLevel());
        assertEquals("SILVER", quizProg.currentTier());
        assertEquals(25, quizProg.nextTarget());
        assertEquals("GOLD", quizProg.nextTier());

        BadgeCategoryProgress streakProg = profile.badgeProgress().stream()
                .filter(p -> p.category().equals("STREAK"))
                .findFirst()
                .orElseThrow();
        assertEquals(3, streakProg.nextTarget());
        assertEquals(6, streakProg.levels().size()); // 3, 7, 30, 60, 100, 365
    }
}
