package com.studygenie.backend.dto.admin;

public record AdminReportCountsDto(
        long openCourseReports,
        long openChatReports,
        long openGenieReports
) {
}
