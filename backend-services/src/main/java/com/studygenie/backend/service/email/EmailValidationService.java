package com.studygenie.backend.service.email;

import com.studygenie.backend.exception.BadRequestException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.naming.NamingEnumeration;
import javax.naming.NamingException;
import javax.naming.directory.Attribute;
import javax.naming.directory.Attributes;
import javax.naming.directory.DirContext;
import javax.naming.directory.InitialDirContext;
import java.util.Hashtable;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Validates email syntax and checks DNS MX records for the email domain
 * to reject typos and non-existent/unreachable domains before sending OTP emails.
 */
@Service
public class EmailValidationService {

    private static final Logger log = LoggerFactory.getLogger(EmailValidationService.class);

    private static final Pattern EMAIL_SYNTAX_PATTERN = Pattern.compile(
            "^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$"
    );

    private final boolean dnsCheckEnabled;

    public EmailValidationService() {
        this(true);
    }

    @Autowired
    public EmailValidationService(
            @Value("${auth.email-verification.dns-check-enabled:true}") boolean dnsCheckEnabled) {
        this.dnsCheckEnabled = dnsCheckEnabled;
    }

    public void validateEmailAndDomain(String email) {
        if (email == null || email.isBlank()) {
            throw new BadRequestException("Email address is required", "INVALID_EMAIL");
        }

        String trimmed = email.trim().toLowerCase(Locale.ROOT);
        if (trimmed.length() > 150 || !EMAIL_SYNTAX_PATTERN.matcher(trimmed).matches()) {
            throw new BadRequestException("Please enter a valid email address", "INVALID_EMAIL");
        }

        int atIdx = trimmed.lastIndexOf('@');
        if (atIdx <= 0 || atIdx >= trimmed.length() - 1) {
            throw new BadRequestException("Please enter a valid email address", "INVALID_EMAIL");
        }

        String domain = trimmed.substring(atIdx + 1);
        String tld = domain.substring(domain.lastIndexOf('.') + 1);
        if (tld.length() < 2) {
            throw new BadRequestException("Email domain is invalid", "INVALID_EMAIL_DOMAIN");
        }

        if (dnsCheckEnabled && !hasValidMxRecord(domain)) {
            throw new BadRequestException(
                    "The email domain '" + domain + "' cannot receive emails. Please check for typos and use a valid email address.",
                    "INVALID_EMAIL_DOMAIN"
            );
        }
    }

    protected boolean hasValidMxRecord(String domain) {
        DirContext context = null;
        try {
            Hashtable<String, String> env = new Hashtable<>();
            env.put("java.naming.factory.initial", "com.sun.jndi.dns.DnsContextFactory");
            env.put("com.sun.jndi.dns.timeout.initial", "3000");
            env.put("com.sun.jndi.dns.timeout.retries", "1");

            context = new InitialDirContext(env);
            Attributes attrs = context.getAttributes(domain, new String[]{"MX"});
            Attribute mxAttr = attrs.get("MX");
            if (mxAttr == null || mxAttr.size() == 0) {
                log.warn("No MX records found for email domain: {}", domain);
                return false;
            }

            NamingEnumeration<?> all = mxAttr.getAll();
            while (all.hasMore()) {
                String value = String.valueOf(all.next()).trim();
                // RFC 7505 Null MX record ("0 .") means the domain explicitly does not accept mail
                if (!value.isEmpty() && !value.endsWith(" .") && !value.equals(".")) {
                    return true;
                }
            }
            return false;
        } catch (NamingException ex) {
            log.warn("DNS MX lookup failed for domain '{}': {}", domain, ex.getMessage());
            return false;
        } finally {
            if (context != null) {
                try {
                    context.close();
                } catch (NamingException ignored) {
                }
            }
        }
    }
}
