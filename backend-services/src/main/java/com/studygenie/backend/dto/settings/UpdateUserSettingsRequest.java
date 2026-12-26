package com.studygenie.backend.dto.settings;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

import java.util.List;

@JsonIgnoreProperties(ignoreUnknown = true)
public record UpdateUserSettingsRequest(
        PomodoroSettingsDto pomodoro,
        PrivacySettingsDto privacy,
        LanguageRegionSettingsDto languageRegion,
        List<AvailabilityBlockDto> availability
) {}
