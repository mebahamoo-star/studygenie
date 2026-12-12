package com.studygenie.backend.dto.chat;

import com.studygenie.backend.entity.enums.ChatMessageType;
import jakarta.validation.constraints.NotBlank;

public record SendChatMessageRequest(
        @NotBlank(message = "Message content cannot be blank")
        String content,
        ChatMessageType type,
        Long parentId,
        Long topicId
) {
}
