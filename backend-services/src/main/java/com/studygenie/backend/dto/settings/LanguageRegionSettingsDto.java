package com.studygenie.backend.dto.settings;

public record LanguageRegionSettingsDto(
        String language,
        String timezone,
        String timeFormat,
        String firstDayOfWeek
) {}
