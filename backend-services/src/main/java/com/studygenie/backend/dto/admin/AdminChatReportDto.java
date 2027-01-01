package com.studygenie.backend.dto.admin;

import java.time.LocalDateTime;
import java.util.List;

public record AdminChatReportDto(
        Long id,
        String reportType,
        Long messageId,
        Long courseId,
        String courseName,
        Long reporterId,
        String reporterName,
        String reporterEmail,
        String reason,
        String details,
        String status,
        String adminNote,
        Long resolvedById,
        String resolvedBy,
        LocalDateTime resolvedAt,
        LocalDateTime updatedAt,
        LocalDateTime createdAt,
        String messageContentSnapshot,
        Long messageAuthorId,
        String messageAuthorName,
        LocalDateTime messageCreatedAt,
        boolean messageDeleted,
        boolean authorMuted,
        long reportCount,
        List<String> reasons
) {
}
