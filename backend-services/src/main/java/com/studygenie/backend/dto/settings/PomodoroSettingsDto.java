package com.studygenie.backend.dto.settings;

/**
 * Server-persisted Pomodoro settings matching frontend {@code usePomodoroSettings}.
 * {@code browserNotifications} is intentionally excluded because notification permission is per-device.
 */
public record PomodoroSettingsDto(
        Integer focusMinutes,
        Integer shortBreakMinutes,
        Integer longBreakMinutes,
        Integer sessionsBeforeLongBreak,
        Boolean autoStartBreaks,
        Boolean autoStartNextFocus,
        Boolean soundEnabled,
        Integer soundVolume
) {}
