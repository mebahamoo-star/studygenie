package com.studygenie.backend.entity.enums;

public enum CourseType {
    THEORY,
    PROBLEM_SOLVING,
    MIXED;

    public static CourseType fromString(String raw) {
        if (raw == null || raw.isBlank()) {
            return THEORY;
        }
        String norm = raw.trim().toUpperCase().replace('-', '_').replace(' ', '_');
        return switch (norm) {
            case "PROBLEM_SOLVING", "PROBLEMSOLVING" -> PROBLEM_SOLVING;
            case "MIXED" -> MIXED;
            default -> THEORY;
        };
    }
}
