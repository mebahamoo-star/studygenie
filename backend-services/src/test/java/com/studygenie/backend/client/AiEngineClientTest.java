package com.studygenie.backend.client;

import com.studygenie.backend.config.AiEngineConfig;
import com.studygenie.backend.config.AiEngineProperties;
import com.studygenie.backend.dto.ai.GenerateStudyKitRequest;
import com.studygenie.backend.exception.AiEngineBadRequestException;
import com.studygenie.backend.exception.AiEngineLimitExceededException;
import com.studygenie.backend.exception.AiEngineUnavailableException;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.RestClient;

import java.io.IOException;
import java.time.Duration;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class AiEngineClientTest {

    private MockWebServer mockWebServer;
    private AiEngineClientImpl client;

    @BeforeEach
    void setUp() throws IOException {
        mockWebServer = new MockWebServer();
        mockWebServer.start();

        AiEngineProperties props = new AiEngineProperties();
        props.setBaseUrl(mockWebServer.url("/v1").toString());
        props.setInternalToken("test-token");
        props.setConnectTimeout(Duration.ofSeconds(1));
        props.setReadTimeout(Duration.ofSeconds(1));

        AiEngineConfig config = new AiEngineConfig();
        RestClient restClient = config.aiEngineRestClient(props, RestClient.builder());
        client = new AiEngineClientImpl(restClient);
    }

    @AfterEach
    void tearDown() throws IOException {
        mockWebServer.shutdown();
    }

    @Test
    void testGenerateStudyKit_Success() {
        mockWebServer.enqueue(new MockResponse()
                .setBody("{\"success\":true,\"data\":{\"topics\":[],\"failed_topics\":[],\"meta\":{\"duration_ms\":100}}}")
                .addHeader("Content-Type", "application/json"));

        GenerateStudyKitRequest req = new GenerateStudyKitRequest("Course", "auto", List.of(), 5, 5);
        client.generateStudyKit(req, 1L, 10L);
    }

    @Test
    void testGenerateStudyKit_BadRequest() {
        mockWebServer.enqueue(new MockResponse().setResponseCode(400));
        GenerateStudyKitRequest req = new GenerateStudyKitRequest("Course", "auto", List.of(), 5, 5);
        assertThrows(AiEngineBadRequestException.class, () -> client.generateStudyKit(req, 1L, 10L));
    }

    @Test
    void testGenerateStudyKit_ServerError() {
        mockWebServer.enqueue(new MockResponse().setResponseCode(500));
        GenerateStudyKitRequest req = new GenerateStudyKitRequest("Course", "auto", List.of(), 5, 5);
        assertThrows(AiEngineUnavailableException.class, () -> client.generateStudyKit(req, 1L, 10L));
    }

    @Test
    void testGenerateStudyKit_LimitExceededOnlyWithLimitErrorCode() {
        mockWebServer.enqueue(new MockResponse()
                .setResponseCode(429)
                .addHeader("Content-Type", "application/json")
                .setBody("{\"success\":false,\"message\":\"Course budget exceeded\",\"error_code\":\"COURSE_BUDGET_EXCEEDED\"}"));
        GenerateStudyKitRequest req = new GenerateStudyKitRequest("Course", "auto", List.of(), 5, 5);
        AiEngineLimitExceededException ex = assertThrows(
                AiEngineLimitExceededException.class,
                () -> client.generateStudyKit(req, 1L, 10L)
        );
        assertEquals("COURSE_BUDGET_EXCEEDED", ex.getErrorCode());
    }

    @Test
    void testGenerateStudyKit_Plain429IsUnavailable() {
        mockWebServer.enqueue(new MockResponse()
                .setResponseCode(429)
                .addHeader("Content-Type", "application/json")
                .setBody("{\"success\":false,\"message\":\"Rate limited\"}"));
        GenerateStudyKitRequest req = new GenerateStudyKitRequest("Course", "auto", List.of(), 5, 5);
        assertThrows(AiEngineUnavailableException.class, () -> client.generateStudyKit(req, 1L, 10L));
    }

    @Test
    void testGenerateStudyKit_Plain402IsNonTransientBillingError() {
        mockWebServer.enqueue(new MockResponse()
                .setResponseCode(402)
                .addHeader("Content-Type", "application/json")
                .setBody("{\"success\":false,\"message\":\"Payment required\"}"));
        GenerateStudyKitRequest req = new GenerateStudyKitRequest("Course", "auto", List.of(), 5, 5);
        AiEngineBadRequestException ex = assertThrows(
                AiEngineBadRequestException.class,
                () -> client.generateStudyKit(req, 1L, 10L)
        );
        assertTrue(ex.getMessage().toLowerCase().contains("billing")
                || ex.getMessage().toLowerCase().contains("credit"));
    }

    @Test
    void testGenerateStudyKit_TooManyTopicsMapsToNonTransientLimitExceeded() {
        mockWebServer.enqueue(new MockResponse()
                .setResponseCode(422)
                .addHeader("Content-Type", "application/json")
                .setBody("{\"success\":false,\"message\":\"Too many topics selected (16). Maximum allowed per study kit request is 15.\",\"error_code\":\"TOO_MANY_TOPICS\"}"));
        GenerateStudyKitRequest req = new GenerateStudyKitRequest("Course", "auto", List.of(), 5, 5);
        AiEngineLimitExceededException ex = assertThrows(
                AiEngineLimitExceededException.class,
                () -> client.generateStudyKit(req, 1L, 10L)
        );
        assertEquals("TOO_MANY_TOPICS", ex.getErrorCode());
        assertTrue(ex.getMessage().contains("15"));
    }

    @Test
    void testGenerateStudyKit_TooManyChunksMapsToNonTransientLimitExceeded() {
        mockWebServer.enqueue(new MockResponse()
                .setResponseCode(422)
                .addHeader("Content-Type", "application/json")
                .setBody("{\"success\":false,\"message\":\"This document is too large (11 chapter chunks). Maximum allowed per upload is 10.\",\"error_code\":\"TOO_MANY_CHUNKS\"}"));
        GenerateStudyKitRequest req = new GenerateStudyKitRequest("Course", "auto", List.of(), 5, 5);
        AiEngineLimitExceededException ex = assertThrows(
                AiEngineLimitExceededException.class,
                () -> client.generateStudyKit(req, 1L, 10L)
        );
        assertEquals("TOO_MANY_CHUNKS", ex.getErrorCode());
        assertTrue(ex.getMessage().contains("10"));
    }

    @Test
    void testGenerateStudyKit_OutputTruncatedMapsToNonTransientLimitExceeded() {
        mockWebServer.enqueue(new MockResponse()
                .setResponseCode(422)
                .addHeader("Content-Type", "application/json")
                .setBody("{\"success\":false,\"message\":\"The chapter is too large and the output was truncated. Please split it into smaller parts and try again.\",\"error_code\":\"OUTPUT_TRUNCATED\"}"));
        GenerateStudyKitRequest req = new GenerateStudyKitRequest("Course", "auto", List.of(), 5, 5);
        AiEngineLimitExceededException ex = assertThrows(
                AiEngineLimitExceededException.class,
                () -> client.generateStudyKit(req, 1L, 10L)
        );
        assertEquals("OUTPUT_TRUNCATED", ex.getErrorCode());
        assertTrue(ex.getMessage().toLowerCase().contains("split"));
    }
}
