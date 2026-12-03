package com.studygenie.backend.service.email;

import com.studygenie.backend.exception.EmailDeliveryException;
import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;
import org.springframework.web.util.HtmlUtils;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

@Service
public class EmailService {

    private static final Logger log = LoggerFactory.getLogger(EmailService.class);

    private final JavaMailSender mailSender;
    private final String fromAddress;
    private final String mailUsername;
    private final String frontendUrl;
    private final long resetExpirationMinutes;

    public EmailService(
            JavaMailSender mailSender,
            @Value("${app.mail.from:}") String fromAddress,
            @Value("${spring.mail.username:}") String mailUsername,
            @Value("${app.frontend-url:http://localhost:5173}") String frontendUrl,
            @Value("${auth.password-reset.expiration-minutes:15}") long resetExpirationMinutes) {
        this.mailSender = mailSender;
        this.fromAddress = fromAddress;
        this.mailUsername = mailUsername;
        this.frontendUrl = frontendUrl;
        this.resetExpirationMinutes = resetExpirationMinutes;
    }

    public void sendPasswordResetEmail(String toEmail, String recipientName, String resetCode) {
        String sender = resolveSenderAddress();
        if (sender.isBlank()) {
            log.error("Cannot send password reset email: MAIL_USERNAME / app.mail.from is not configured.");
            throw new EmailDeliveryException("Email service is not configured. Please contact support.");
        }

        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(message, true, StandardCharsets.UTF_8.name());
            helper.setFrom(sender);
            helper.setTo(toEmail);
            helper.setSubject("StudyGenie — Password Reset Verification Code");
            helper.setText(buildPasswordResetHtml(recipientName, toEmail, resetCode), true);

            mailSender.send(message);
            log.info("Password reset email sent to {}", toEmail);
        } catch (MessagingException | MailException ex) {
            log.error("Failed to send password reset email to {}: {}", toEmail, ex.getMessage(), ex);
            throw new EmailDeliveryException("Failed to send password reset email. Please try again later.");
        }
    }

    public void sendVerificationOtpEmail(String toEmail, String recipientName, String otpCode) {
        String sender = resolveSenderAddress();
        if (sender.isBlank()) {
            log.error("Cannot send verification email: MAIL_USERNAME / app.mail.from is not configured.");
            throw new EmailDeliveryException("Email service is not configured. Please contact support.");
        }

        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(message, true, StandardCharsets.UTF_8.name());
            helper.setFrom(sender);
            helper.setTo(toEmail);
            helper.setSubject("StudyGenie — Verify Your Email Address");
            helper.setText(buildVerificationOtpHtml(recipientName, otpCode), true);

            mailSender.send(message);
            log.info("Verification OTP email sent to {}", toEmail);
        } catch (MessagingException | MailException ex) {
            log.error("Failed to send verification OTP email to {}: {}", toEmail, ex.getMessage(), ex);
            throw new EmailDeliveryException("Failed to send verification email. Please try again later.");
        }
    }

    private String buildVerificationOtpHtml(String recipientName, String otpCode) {
        String safeName = (recipientName != null && !recipientName.isBlank())
                ? HtmlUtils.htmlEscape(recipientName.trim())
                : "there";
        String safeCode = HtmlUtils.htmlEscape(otpCode);

        return """
                <!DOCTYPE html>
                <html lang="en">
                <head>
                  <meta charset="UTF-8">
                  <meta name="viewport" content="width=device-width, initial-scale=1.0">
                  <title>Verify Your StudyGenie Email</title>
                </head>
                <body style="margin:0;padding:0;background-color:#f4f6fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
                  <table role="presentation" width="100%%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
                    <tr>
                      <td align="center">
                        <table role="presentation" width="100%%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(15,23,42,0.08);">
                          <tr>
                            <td style="background:linear-gradient(135deg,#4f46e5,#7c3aed);padding:28px 32px;text-align:center;">
                              <h1 style="margin:0;font-size:24px;font-weight:700;color:#ffffff;letter-spacing:-0.02em;">StudyGenie</h1>
                              <p style="margin:6px 0 0;font-size:14px;color:#e0e7ff;">Email Verification</p>
                            </td>
                          </tr>
                          <tr>
                            <td style="padding:32px;">
                              <p style="margin:0 0 16px;font-size:16px;line-height:1.5;">Hi %s,</p>
                              <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#475569;">
                                Welcome to StudyGenie! Enter the 6-digit verification code below to activate your account and start studying.
                              </p>
                              <div style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:20px;text-align:center;margin:0 0 24px;">
                                <div style="font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;color:#64748b;margin-bottom:8px;">Verification Code</div>
                                <div style="font-size:32px;font-weight:700;letter-spacing:8px;color:#4f46e5;font-family:monospace;">%s</div>
                              </div>
                              <p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#64748b;">
                                This code will expire in <strong>10 minutes</strong>.
                              </p>
                              <p style="margin:0;font-size:13px;line-height:1.5;color:#64748b;">
                                If you didn't create a StudyGenie account, you can safely ignore this email.
                              </p>
                            </td>
                          </tr>
                          <tr>
                            <td style="background-color:#f8fafc;padding:18px 32px;text-align:center;border-top:1px solid #e2e8f0;">
                              <p style="margin:0;font-size:12px;color:#94a3b8;">StudyGenie Academic Assistant</p>
                            </td>
                          </tr>
                        </table>
                      </td>
                    </tr>
                  </table>
                </body>
                </html>
                """.formatted(safeName, safeCode);
    }

    private String resolveSenderAddress() {
        if (fromAddress != null && !fromAddress.isBlank()) {
            return fromAddress.trim();
        }
        return mailUsername != null ? mailUsername.trim() : "";
    }

    private String buildPasswordResetHtml(String recipientName, String email, String resetCode) {
        String safeName = (recipientName != null && !recipientName.isBlank())
                ? HtmlUtils.htmlEscape(recipientName.trim())
                : "there";
        String safeCode = HtmlUtils.htmlEscape(resetCode);
        String baseUrl = frontendUrl != null ? frontendUrl.replaceAll("/+$", "") : "http://localhost:5173";
        String resetUrl = baseUrl + "/forgot-password?email="
                + URLEncoder.encode(email, StandardCharsets.UTF_8)
                + "&code=" + URLEncoder.encode(resetCode, StandardCharsets.UTF_8);

        return """
                <!DOCTYPE html>
                <html lang="en">
                <head>
                  <meta charset="UTF-8">
                  <meta name="viewport" content="width=device-width, initial-scale=1.0">
                  <title>Reset Your StudyGenie Password</title>
                </head>
                <body style="margin:0;padding:0;background-color:#f4f6fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
                  <table role="presentation" width="100%%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
                    <tr>
                      <td align="center">
                        <table role="presentation" width="100%%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(15,23,42,0.08);">
                          <tr>
                            <td style="background:linear-gradient(135deg,#4f46e5,#7c3aed);padding:28px 32px;text-align:center;">
                              <h1 style="margin:0;font-size:24px;font-weight:700;color:#ffffff;letter-spacing:-0.02em;">StudyGenie</h1>
                              <p style="margin:6px 0 0;font-size:14px;color:#e0e7ff;">Password Reset Request</p>
                            </td>
                          </tr>
                          <tr>
                            <td style="padding:32px;">
                              <p style="margin:0 0 16px;font-size:16px;line-height:1.5;">Hi %s,</p>
                              <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#475569;">
                                We received a request to reset your StudyGenie password. Enter the 6-digit verification code below or click the button to continue.
                              </p>
                              <div style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:20px;text-align:center;margin:0 0 24px;">
                                <div style="font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;color:#64748b;margin-bottom:8px;">Verification Code</div>
                                <div style="font-size:32px;font-weight:700;letter-spacing:8px;color:#4f46e5;font-family:monospace;">%s</div>
                              </div>
                              <div style="text-align:center;margin:0 0 24px;">
                                <a href="%s" style="display:inline-block;background-color:#4f46e5;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 28px;border-radius:10px;">
                                  Reset Password
                                </a>
                              </div>
                              <p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#64748b;">
                                This code will expire in <strong>%d minutes</strong>.
                              </p>
                              <p style="margin:0;font-size:13px;line-height:1.5;color:#64748b;">
                                If you didn't request a password reset, you can safely ignore this email—your password will remain unchanged.
                              </p>
                            </td>
                          </tr>
                          <tr>
                            <td style="background-color:#f8fafc;padding:18px 32px;text-align:center;border-top:1px solid #e2e8f0;">
                              <p style="margin:0;font-size:12px;color:#94a3b8;">StudyGenie Academic Assistant</p>
                            </td>
                          </tr>
                        </table>
                      </td>
                    </tr>
                  </table>
                </body>
                </html>
                """.formatted(safeName, safeCode, HtmlUtils.htmlEscape(resetUrl), resetExpirationMinutes);
    }
}
