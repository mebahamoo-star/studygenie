package com.studygenie.backend.dto.chat;

import java.util.List;

public record ChatThreadDto(
        ChatMessageDto question,
        List<ChatMessageDto> replies
) {
}
