package com.studygenie.backend;

import com.studygenie.backend.config.ProductionSecretsValidator;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.TestPropertySource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest
@TestPropertySource(properties = {
        "internal.service-token=dummy-token-for-test",
        // Dummy DB url to avoid mysql failure during context load
        "spring.datasource.url=jdbc:h2:mem:testdb",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "jwt.secret=dummy-jwt-secret-for-test-must-be-at-least-32-bytes-long"
})
class InternalTokenProdProfileTest {

    @Value("${internal.service-token}")
    private String serviceToken;

    @Test
    void contextLoadsWithTokenInDefaultProfile() {
        assertThat(serviceToken).isEqualTo("dummy-token-for-test");
    }

    @Test
    void validatorRejectsEmptyOrDefaultServiceTokenInNonDevProfile() {
        ProductionSecretsValidator emptyTokenValidator = new ProductionSecretsValidator(
                "jdbc:mysql://localhost:3306/studygenie",
                "a-very-strong-db-password",
                "a-very-strong-non-default-jwt-secret-1234567890",
                "a-very-strong-ai-internal-token-1234567890",
                ""
        );
        assertThatThrownBy(emptyTokenValidator::validateRequiredSecrets)
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("INTERNAL_SERVICE_TOKEN");

        ProductionSecretsValidator weakTokenValidator = new ProductionSecretsValidator(
                "jdbc:mysql://localhost:3306/studygenie",
                "a-very-strong-db-password",
                "a-very-strong-non-default-jwt-secret-1234567890",
                "a-very-strong-ai-internal-token-1234567890",
                "dev-service-token-change-me"
        );
        assertThatThrownBy(weakTokenValidator::validateRequiredSecrets)
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("INTERNAL_SERVICE_TOKEN");
    }
}


