package com.studygenie.backend.service.gamification.badge;

import com.studygenie.backend.dto.gamification.Badge;
import com.studygenie.backend.dto.gamification.BadgeCategoryProgress;
import com.studygenie.backend.dto.gamification.GamificationProfile;
import com.studygenie.backend.enums.ActionType;

import java.time.Clock;
import java.time.Instant;
import java.util.*;

public final class ProgressiveBadgeCatalog {

    public record LevelDef(int level, String tier, String badgeId, String name, String description, int threshold) {}

    public record CategoryDef(String category, String title, String unit, List<LevelDef> levels) {
        public int evaluateMetric(GamificationProfile profile) {
            return switch (category) {
                case "STREAK" -> Math.max(profile.currentStreakDays(), profile.longestStreakDays());
                case "XP" -> profile.currentXp();
                case "QUIZ" -> profile.actionCounts().getOrDefault(ActionType.QUIZ_PASSED, 0)
                        + profile.actionCounts().getOrDefault(ActionType.QUIZ_ATTEMPTED, 0);
                case "FLASHCARDS" -> profile.actionCounts().getOrDefault(ActionType.FLASHCARDS_REVIEWED, 0);
                case "SYLLABUS" -> profile.actionCounts().getOrDefault(ActionType.SYLLABUS_UPLOADED, 0);
                case "POMODORO" -> profile.actionCounts().getOrDefault(ActionType.POMODORO_COMPLETED, 0);
                case "PLAN_TASKS" -> profile.actionCounts().getOrDefault(ActionType.PLAN_TASK_COMPLETED, 0);
                default -> 0;
            };
        }
    }

    public static final List<CategoryDef> CATEGORIES = List.of(
            new CategoryDef("STREAK", "Study Streak", "days", List.of(
                    new LevelDef(1, "BRONZE", "STREAK_3", "3-Day Streak", "Maintain a 3-day study streak", 3),
                    new LevelDef(2, "SILVER", "STREAK_7", "7-Day Streak", "Maintain a 7-day study streak", 7),
                    new LevelDef(3, "GOLD", "STREAK_30", "30-Day Streak", "Maintain a 30-day study streak", 30),
                    new LevelDef(4, "PLATINUM", "STREAK_60", "60-Day Streak", "Maintain a 60-day study streak", 60),
                    new LevelDef(5, "DIAMOND", "STREAK_100", "100-Day Streak", "Maintain a 100-day study streak", 100),
                    new LevelDef(6, "LEGEND", "STREAK_365", "365-Day Streak", "Maintain a 365-day study streak", 365)
            )),
            new CategoryDef("XP", "Total XP", "XP", List.of(
                    new LevelDef(1, "BRONZE", "XP_500", "XP Apprentice", "Earn 500 total XP", 500),
                    new LevelDef(2, "SILVER", "XP_1500", "XP Scholar", "Earn 1,500 total XP", 1500),
                    new LevelDef(3, "GOLD", "XP_5000", "XP Master", "Earn 5,000 total XP", 5000),
                    new LevelDef(4, "PLATINUM", "XP_10000", "XP Grandmaster", "Earn 10,000 total XP", 10000),
                    new LevelDef(5, "DIAMOND", "XP_25000", "Grand Genie", "Earn 25,000 total XP", 25000)
            )),
            new CategoryDef("QUIZ", "Completed Quizzes", "quizzes", List.of(
                    new LevelDef(1, "BRONZE", "QUIZ_1", "First Quiz", "Complete 1 quiz", 1),
                    new LevelDef(2, "SILVER", "QUIZ_10", "Quiz Enthusiast", "Complete 10 quizzes", 10),
                    new LevelDef(3, "GOLD", "QUIZ_25", "Quiz Challenger", "Complete 25 quizzes", 25),
                    new LevelDef(4, "PLATINUM", "QUIZ_50", "Quiz Expert", "Complete 50 quizzes", 50),
                    new LevelDef(5, "DIAMOND", "QUIZ_100", "Quiz Legend", "Complete 100 quizzes", 100)
            )),
            new CategoryDef("FLASHCARDS", "Reviewed Flashcards", "cards", List.of(
                    new LevelDef(1, "BRONZE", "FLASHCARDS_50", "Card Starter", "Review 50 flashcards", 50),
                    new LevelDef(2, "SILVER", "FLASHCARDS_200", "Memory Builder", "Review 200 flashcards", 200),
                    new LevelDef(3, "GOLD", "FLASHCARDS_500", "Recall Pro", "Review 500 flashcards", 500),
                    new LevelDef(4, "PLATINUM", "FLASHCARDS_1000", "Deck Master", "Review 1,000 flashcards", 1000),
                    new LevelDef(5, "DIAMOND", "FLASHCARDS_2500", "Flashcard Savant", "Review 2,500 flashcards", 2500)
            )),
            new CategoryDef("SYLLABUS", "Course Uploads", "uploads", List.of(
                    new LevelDef(1, "BRONZE", "SYLLABUS_1", "First Upload", "Upload 1 course syllabus", 1),
                    new LevelDef(2, "SILVER", "SYLLABUS_3", "Course Collector", "Upload 3 course syllabi", 3),
                    new LevelDef(3, "GOLD", "SYLLABUS_5", "Semester Planner", "Upload 5 course syllabi", 5),
                    new LevelDef(4, "PLATINUM", "SYLLABUS_10", "Curriculum Archivist", "Upload 10 course syllabi", 10),
                    new LevelDef(5, "DIAMOND", "SYLLABUS_20", "Dean's Scholar", "Upload 20 course syllabi", 20)
            )),
            new CategoryDef("POMODORO", "Focus Sessions", "sessions", List.of(
                    new LevelDef(1, "BRONZE", "POMODORO_1", "Focused Start", "Complete 1 Pomodoro session", 1),
                    new LevelDef(2, "SILVER", "POMODORO_10", "Deep Worker", "Complete 10 Pomodoro sessions", 10),
                    new LevelDef(3, "GOLD", "POMODORO_25", "Timekeeper", "Complete 25 Pomodoro sessions", 25),
                    new LevelDef(4, "PLATINUM", "POMODORO_50", "Flow Master", "Complete 50 Pomodoro sessions", 50),
                    new LevelDef(5, "DIAMOND", "POMODORO_100", "Zen Scholar", "Complete 100 Pomodoro sessions", 100)
            )),
            new CategoryDef("PLAN_TASKS", "Study Tasks", "tasks", List.of(
                    new LevelDef(1, "BRONZE", "PLAN_TASKS_5", "Task Tackler", "Complete 5 study plan tasks", 5),
                    new LevelDef(2, "SILVER", "PLAN_TASKS_25", "Consistent Planner", "Complete 25 study plan tasks", 25),
                    new LevelDef(3, "GOLD", "PLAN_TASKS_50", "Goal Crusher", "Complete 50 study plan tasks", 50),
                    new LevelDef(4, "PLATINUM", "PLAN_TASKS_100", "Execution Pro", "Complete 100 study plan tasks", 100),
                    new LevelDef(5, "DIAMOND", "PLAN_TASKS_250", "Master Strategist", "Complete 250 study plan tasks", 250)
            ))
    );

    private ProgressiveBadgeCatalog() {}

    public static List<Badge> evaluateUnlocked(GamificationProfile profile, Clock clock) {
        List<Badge> result = new ArrayList<>();
        Instant now = clock.instant();
        for (CategoryDef cat : CATEGORIES) {
            int value = cat.evaluateMetric(profile);
            for (LevelDef lvl : cat.levels()) {
                if (value >= lvl.threshold()) {
                    result.add(new Badge(
                            lvl.badgeId(),
                            lvl.name(),
                            lvl.description(),
                            now,
                            cat.category(),
                            lvl.level(),
                            lvl.tier()
                    ));
                }
            }
        }
        return result;
    }

    public static List<Badge> mergeEarnedBadges(GamificationProfile profile, Clock clock) {
        Map<String, Badge> byId = new LinkedHashMap<>();
        for (Badge b : profile.unlockedBadges()) {
            byId.put(b.id(), b);
        }
        for (Badge b : evaluateUnlocked(profile, clock)) {
            byId.putIfAbsent(b.id(), b);
        }
        return List.copyOf(byId.values());
    }

    public static List<BadgeCategoryProgress> buildProgress(GamificationProfile profile) {
        Map<String, Badge> unlockedById = new HashMap<>();
        for (Badge b : profile.unlockedBadges()) {
            unlockedById.put(b.id().toUpperCase(), b);
        }

        List<BadgeCategoryProgress> progressList = new ArrayList<>();
        for (CategoryDef cat : CATEGORIES) {
            int value = cat.evaluateMetric(profile);
            int highestLevel = 0;
            String highestTier = "NONE";
            Integer nextTarget = null;
            Integer nextLevel = null;
            String nextTier = null;

            List<BadgeCategoryProgress.BadgeLevelItem> items = new ArrayList<>();
            for (LevelDef lvl : cat.levels()) {
                Badge existing = unlockedById.get(lvl.badgeId().toUpperCase());
                boolean unlocked = existing != null || value >= lvl.threshold();
                if (unlocked) {
                    if (lvl.level() > highestLevel) {
                        highestLevel = lvl.level();
                        highestTier = lvl.tier();
                    }
                } else if (nextTarget == null) {
                    nextTarget = lvl.threshold();
                    nextLevel = lvl.level();
                    nextTier = lvl.tier();
                }
                items.add(new BadgeCategoryProgress.BadgeLevelItem(
                        lvl.badgeId(),
                        lvl.level(),
                        lvl.tier(),
                        lvl.name(),
                        lvl.description(),
                        lvl.threshold(),
                        unlocked,
                        existing != null ? existing.unlockedAt() : null
                ));
            }

            progressList.add(new BadgeCategoryProgress(
                    cat.category(),
                    cat.title(),
                    cat.unit(),
                    value,
                    highestLevel,
                    highestTier,
                    nextTarget,
                    nextLevel,
                    nextTier,
                    items
            ));
        }
        return List.copyOf(progressList);
    }
}
