package com.studygenie.backend.dto.settings;

public record AvailabilityBlockDto(
        String dayOfWeek,
        String startTime,
        String endTime
) {}
