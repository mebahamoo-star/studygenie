package com.studygenie.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * Thrown when outbound email delivery fails or mail configuration is incomplete.
 */
public class EmailDeliveryException extends ApiException {

    public EmailDeliveryException(String message) {
        super(message, HttpStatus.SERVICE_UNAVAILABLE, "EMAIL_DELIVERY_FAILED");
    }
}
