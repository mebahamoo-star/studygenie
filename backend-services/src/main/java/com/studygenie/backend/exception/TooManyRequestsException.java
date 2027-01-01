package com.studygenie.backend.exception;

import org.springframework.http.HttpStatus;

public class TooManyRequestsException extends ApiException {
    public TooManyRequestsException(String message) {
        super(message, HttpStatus.TOO_MANY_REQUESTS);
    }

    public TooManyRequestsException(String message, String errorCode) {
        super(message, HttpStatus.TOO_MANY_REQUESTS, errorCode);
    }
}
