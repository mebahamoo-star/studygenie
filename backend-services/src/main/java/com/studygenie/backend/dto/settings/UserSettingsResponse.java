package com.studygenie.backend.dto.settings;

import java.util.List;

public record UserSettingsResponse(
        boolean hasSavedSettings,
        boolean hasSavedAvailability,
        ProfileSummaryDto profile,
        PomodoroSettingsDto pomodoro,
        List<AvailabilityBlockDto> availability,
        PrivacySettingsDto privacy,
        LanguageRegionSettingsDto languageRegion
) {}
