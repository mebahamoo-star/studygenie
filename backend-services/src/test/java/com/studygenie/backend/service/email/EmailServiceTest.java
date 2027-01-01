package com.studygenie.backend.service.email;

import com.studygenie.backend.exception.EmailDeliveryException;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;

import java.util.Properties;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class EmailServiceTest {

    @Test
    void sendPasswordResetEmail_buildsUtf8HtmlMessageAndSends() throws Exception {
        JavaMailSender mailSender = mock(JavaMailSender.class);
        MimeMessage mimeMessage = new MimeMessage(Session.getInstance(new Properties()));
        when(mailSender.createMimeMessage()).thenReturn(mimeMessage);

        EmailService emailService = new EmailService(
                mailSender,
                "noreply@studygenie.test",
                "noreply@studygenie.test",
                "http://localhost:5173",
                15L
        );

        emailService.sendPasswordResetEmail("student@example.com", "Alice <Student>", "482913");

        ArgumentCaptor<MimeMessage> captor = ArgumentCaptor.forClass(MimeMessage.class);
        verify(mailSender).send(captor.capture());

        MimeMessage sent = captor.getValue();
        assertEquals("StudyGenie — Password Reset Verification Code", sent.getSubject());
        assertEquals("student@example.com", sent.getAllRecipients()[0].toString());
    }

    @Test
    void sendPasswordResetEmail_throwsEmailDeliveryExceptionWhenNotConfigured() {
        JavaMailSender mailSender = mock(JavaMailSender.class);
        EmailService emailService = new EmailService(
                mailSender,
                "",
                "",
                "http://localhost:5173",
                15L
        );

        assertThrows(EmailDeliveryException.class,
                () -> emailService.sendPasswordResetEmail("student@example.com", "Alice", "123456"));
        verify(mailSender, never()).send(any(MimeMessage.class));
    }

    @Test
    void sendPasswordResetEmail_wrapsMailExceptionInEmailDeliveryException() {
        JavaMailSender mailSender = mock(JavaMailSender.class);
        MimeMessage mimeMessage = new MimeMessage(Session.getInstance(new Properties()));
        when(mailSender.createMimeMessage()).thenReturn(mimeMessage);
        doThrow(new MailSendException("SMTP connection refused")).when(mailSender).send(any(MimeMessage.class));

        EmailService emailService = new EmailService(
                mailSender,
                "noreply@studygenie.test",
                "noreply@studygenie.test",
                "http://localhost:5173",
                15L
        );

        EmailDeliveryException ex = assertThrows(EmailDeliveryException.class,
                () -> emailService.sendPasswordResetEmail("student@example.com", "Alice", "123456"));
        assertEquals("EMAIL_DELIVERY_FAILED", ex.getErrorCode());
    }
}
