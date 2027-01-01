package com.studygenie.backend.exception;

import org.springframework.http.HttpStatus;

public class AiEngineLimitExceededException extends ApiException {
    public AiEngineLimitExceededException(String message, String errorCode) {
        super(
                message != null && !message.isBlank() ? message : "AI usage limit reached",
                HttpStatus.TOO_MANY_REQUESTS,
                errorCode != null && !errorCode.isBlank() ? errorCode : "BUDGET_EXCEEDED"
        );
    }
}
