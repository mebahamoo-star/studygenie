package com.studygenie.backend.dto.gamification;

import java.time.Instant;

public record Badge(
        String id,
        String name,
        String description,
        Instant unlockedAt,
        String category,
        Integer level,
        String tier
) {
    public Badge {
        if (category == null || category.isBlank()) {
            category = inferCategory(id);
        }
        if (level == null || level <= 0) {
            level = inferLevel(id);
        }
        if (tier == null || tier.isBlank()) {
            tier = inferTier(level);
        }
    }

    public Badge(String id, String name, String description, Instant unlockedAt) {
        this(id, name, description, unlockedAt, null, null, null);
    }

    public static String inferCategory(String id) {
        if (id == null) return "GENERAL";
        String upper = id.toUpperCase();
        if (upper.startsWith("STREAK")) return "STREAK";
        if (upper.startsWith("XP_") || upper.equals("FIRST_STEP") || upper.equals("GRAND_GENIE")) return "XP";
        if (upper.startsWith("QUIZ") || upper.equals("PERFECT_QUIZ")) return "QUIZ";
        if (upper.startsWith("FLASHCARD") || upper.startsWith("CARDS")) return "FLASHCARDS";
        if (upper.startsWith("SYLLABUS") || upper.equals("FIRST_UPLOAD")) return "SYLLABUS";
        if (upper.startsWith("POMODORO")) return "POMODORO";
        if (upper.startsWith("PLAN_TASK")) return "PLAN_TASKS";
        return "GENERAL";
    }

    public static int inferLevel(String id) {
        if (id == null) return 1;
        return switch (id.toUpperCase()) {
            case "STREAK_3", "XP_500", "QUIZ_1", "FLASHCARDS_50", "SYLLABUS_1", "POMODORO_1", "PLAN_TASKS_5", "FIRST_STEP", "STREAK_MASTER" -> 1;
            case "STREAK_7", "XP_1500", "QUIZ_10", "FLASHCARDS_200", "SYLLABUS_3", "POMODORO_10", "PLAN_TASKS_25" -> 2;
            case "STREAK_30", "XP_5000", "QUIZ_25", "FLASHCARDS_500", "SYLLABUS_5", "POMODORO_25", "PLAN_TASKS_50" -> 3;
            case "STREAK_60", "XP_10000", "QUIZ_50", "FLASHCARDS_1000", "SYLLABUS_10", "POMODORO_50", "PLAN_TASKS_100" -> 4;
            case "STREAK_100", "XP_25000", "QUIZ_100", "FLASHCARDS_2500", "SYLLABUS_20", "POMODORO_100", "PLAN_TASKS_250" -> 5;
            case "STREAK_365" -> 6;
            default -> 1;
        };
    }

    public static String inferTier(int level) {
        return switch (level) {
            case 1 -> "BRONZE";
            case 2 -> "SILVER";
            case 3 -> "GOLD";
            case 4 -> "PLATINUM";
            case 5 -> "DIAMOND";
            case 6 -> "LEGEND";
            default -> "BRONZE";
        };
    }
}
