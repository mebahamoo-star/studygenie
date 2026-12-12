package com.studygenie.backend.dto.chat;

import com.studygenie.backend.entity.enums.ChatMessageType;

import java.time.LocalDateTime;
import java.util.List;

public record ChatMessageDto(
        Long id,
        Long courseId,
        Long senderId,
        String senderName,
        String senderAvatarUrl,
        boolean isCourseOwner,
        String content,
        Long parentId,
        Long topicId,
        String topicTitle,
        ChatMessageType type,
        boolean isAnswer,
        boolean pinned,
        long replyCount,
        LocalDateTime createdAt,
        String botStatus,
        List<GenieCitationDto> citations,
        LocalDateTime cachedFromAt,
        Long triggerMessageId,
        long thumbsUpCount,
        long thumbsDownCount,
        Boolean myFeedback
) {
}
