package com.studygenie.backend.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.dto.ai.*;
import com.studygenie.backend.exception.AiEngineBadRequestException;
import com.studygenie.backend.exception.AiEngineException;
import com.studygenie.backend.exception.AiEngineInvalidResponseException;
import com.studygenie.backend.exception.AiEngineLimitExceededException;
import com.studygenie.backend.exception.AiEngineTimeoutException;
import com.studygenie.backend.exception.AiEngineUnavailableException;
import io.github.resilience4j.circuitbreaker.annotation.CircuitBreaker;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Set;

@Component
public class AiEngineClientImpl implements AiEngineClient {

    private static final Set<String> LIMIT_ERROR_CODES = Set.of(
            "BUDGET_EXCEEDED",
            "COURSE_BUDGET_EXCEEDED",
            "DAILY_BUDGET_EXCEEDED",
            "MONTHLY_BUDGET_EXCEEDED",
            "DAILY_UPLOAD_LIMIT_EXCEEDED",
            "OCR_PAGE_LIMIT_EXCEEDED",
            "MODEL_NOT_PRICED",
            "TOO_MANY_TOPICS",
            "TOO_MANY_CHUNKS",
            "OUTPUT_TRUNCATED"
    );

    private final RestClient restClient;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public AiEngineClientImpl(RestClient aiEngineRestClient) {
        this.restClient = aiEngineRestClient;
    }

    @Override
    @CircuitBreaker(name = "aiEngine")
    public ParseResponseData parseSyllabus(MultipartFile file, String courseName, String languageHint, Long userId, Long courseId) {
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        Path tempFile = null;
        try {
            final String filename = (file.getOriginalFilename() != null && !file.getOriginalFilename().isBlank())
                    ? file.getOriginalFilename()
                    : "syllabus.pdf";
            String suffix = filename.contains(".") ? filename.substring(filename.lastIndexOf('.')) : ".pdf";
            tempFile = Files.createTempFile("sg_ai_upload_", suffix);
            file.transferTo(tempFile);
            final Path resolvedTemp = tempFile;
            FileSystemResource fileResource = new FileSystemResource(resolvedTemp) {
                @Override
                public String getFilename() {
                    return filename;
                }
            };
            body.add("file", fileResource);

            if (courseName != null && !courseName.isBlank()) {
                body.add("course_name", courseName);
            }
            if (languageHint != null && !languageHint.isBlank()) {
                body.add("language_hint", languageHint);
            }

            RestClient.RequestBodySpec spec = restClient.post()
                    .uri("/parse-syllabus")
                    .contentType(MediaType.MULTIPART_FORM_DATA);
            applyContextHeaders(spec, userId, courseId);
            return executeRequest(() -> spec.body(body)
                    .retrieve()
                    .onStatus(HttpStatusCode::is4xxClientError, (req, res) -> throw4xxException(res))
                    .onStatus(HttpStatusCode::is5xxServerError, (req, res) -> throw5xxException(res))
                    .body(new ParameterizedTypeReference<AiEngineResponse<ParseResponseData>>() {}));
        } catch (IOException e) {
            throw new AiEngineUnavailableException("Failed to stream uploaded file to AI Engine: " + e.getMessage());
        } finally {
            if (tempFile != null) {
                try {
                    Files.deleteIfExists(tempFile);
                } catch (IOException ignored) {}
            }
        }
    }

    @Override
    @CircuitBreaker(name = "aiEngine")
    public StudyKitResponseData generateStudyKit(GenerateStudyKitRequest request, Long userId, Long courseId) {
        RestClient.RequestBodySpec spec = restClient.post()
                .uri("/generate-study-kit")
                .contentType(MediaType.APPLICATION_JSON);
        applyContextHeaders(spec, userId, courseId);
        return executeRequest(() -> spec.body(request)
                .retrieve()
                .onStatus(HttpStatusCode::is4xxClientError, (req, res) -> throw4xxException(res))
                .onStatus(HttpStatusCode::is5xxServerError, (req, res) -> throw5xxException(res))
                .body(new ParameterizedTypeReference<AiEngineResponse<StudyKitResponseData>>() {}));
    }

    @Override
    @CircuitBreaker(name = "aiEngine")
    public PlanResponseData generatePlan(GeneratePlanRequest request) {
        return executeRequest(() -> restClient.post()
                .uri("/generate-plan")
                .contentType(MediaType.APPLICATION_JSON)
                .body(request)
                .retrieve()
                .onStatus(HttpStatusCode::is4xxClientError, (req, res) -> throw4xxException(res))
                .onStatus(HttpStatusCode::is5xxServerError, (req, res) -> throw5xxException(res))
                .body(new ParameterizedTypeReference<AiEngineResponse<PlanResponseData>>() {}));
    }

    @Override
    @CircuitBreaker(name = "aiEngine")
    public CheatSheetAiResponseData generateCheatSheets(GenerateCheatSheetsAiRequest request, Long userId, Long courseId) {
        RestClient.RequestBodySpec spec = restClient.post()
                .uri("/generate-cheat-sheets")
                .contentType(MediaType.APPLICATION_JSON);
        applyContextHeaders(spec, userId, courseId);
        return executeRequest(() -> spec.body(request)
                .retrieve()
                .onStatus(HttpStatusCode::is4xxClientError, (req, res) -> throw4xxException(res))
                .onStatus(HttpStatusCode::is5xxServerError, (req, res) -> throw5xxException(res))
                .body(new ParameterizedTypeReference<AiEngineResponse<CheatSheetAiResponseData>>() {}));
    }

    @Override
    public GenieChatAiResponseData askGenie(GenieChatAiRequest request, Long userId, Long courseId) {
        RestClient.RequestBodySpec spec = restClient.post()
                .uri("/genie-chat")
                .contentType(MediaType.APPLICATION_JSON);
        applyContextHeaders(spec, userId, courseId);
        return executeRequest(() -> spec.body(request)
                .retrieve()
                .onStatus(HttpStatusCode::is4xxClientError, (req, res) -> throw4xxException(res))
                .onStatus(HttpStatusCode::is5xxServerError, (req, res) -> throw5xxException(res))
                .body(new ParameterizedTypeReference<AiEngineResponse<GenieChatAiResponseData>>() {}));
    }

    @Override
    public ExtractMaterialTextAiResponse extractMaterialText(byte[] fileBytes, String fileName, Long userId, Long courseId) {
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        String safeName = (fileName != null && !fileName.isBlank()) ? fileName : "material.pdf";
        ByteArrayResource resource = new ByteArrayResource(fileBytes != null ? fileBytes : new byte[0]) {
            @Override
            public String getFilename() {
                return safeName;
            }
        };
        body.add("file", resource);
        RestClient.RequestBodySpec spec = restClient.post()
                .uri("/extract-material-text")
                .contentType(MediaType.MULTIPART_FORM_DATA);
        applyContextHeaders(spec, userId, courseId);
        return executeRequest(() -> spec.body(body)
                .retrieve()
                .onStatus(HttpStatusCode::is4xxClientError, (req, res) -> throw4xxException(res))
                .onStatus(HttpStatusCode::is5xxServerError, (req, res) -> throw5xxException(res))
                .body(new ParameterizedTypeReference<AiEngineResponse<ExtractMaterialTextAiResponse>>() {}));
    }

    private void applyContextHeaders(RestClient.RequestBodySpec spec, Long userId, Long courseId) {
        if (userId != null) {
            spec.header("X-User-Id", String.valueOf(userId));
        }
        if (courseId != null) {
            spec.header("X-Course-Id", String.valueOf(courseId));
        }
    }

    private void throw4xxException(org.springframework.http.client.ClientHttpResponse res) {
        String raw = "";
        try {
            raw = new String(res.getBody().readAllBytes(), StandardCharsets.UTF_8);
        } catch (Exception ignored) {}
        String errorCode = null;
        String message = null;
        try {
            JsonNode node = objectMapper.readTree(raw);
            if (node.hasNonNull("error_code")) {
                errorCode = node.get("error_code").asText();
            }
            if (node.hasNonNull("message")) {
                message = node.get("message").asText();
            }
        } catch (Exception ignored) {}

        int status = 400;
        try {
            status = res.getStatusCode().value();
        } catch (Exception ignored) {}

        if (errorCode != null && LIMIT_ERROR_CODES.contains(errorCode)) {
            throw new AiEngineLimitExceededException(
                    message != null && !message.isBlank() ? message : "AI usage limit reached",
                    errorCode
            );
        }
        if (status == 402) {
            throw new AiEngineBadRequestException(
                    "AI provider credit or billing limit reached. Please check the provider account billing settings."
            );
        }
        if (status == 429) {
            throw new AiEngineUnavailableException(
                    message != null && !message.isBlank() ? message : "Service busy, try again"
            );
        }
        throw new AiEngineBadRequestException("Invalid request to AI Engine: " + raw);
    }

    private void throw5xxException(org.springframework.http.client.ClientHttpResponse res) {
        String body = "";
        try {
            body = new String(res.getBody().readAllBytes(), StandardCharsets.UTF_8);
        } catch (Exception ignored) {}
        try {
            if (res.getStatusCode().value() == 503 || body.contains("SERVICE_BUSY") || body.toLowerCase().contains("service busy")) {
                throw new AiEngineUnavailableException("Service busy, try again");
            }
        } catch (AiEngineUnavailableException ex) {
            throw ex;
        } catch (Exception ignored) {}
        throw new AiEngineUnavailableException("AI Engine is unavailable");
    }

    private <T> T executeRequest(RequestExecutor<AiEngineResponse<T>> executor) {
        try {
            AiEngineResponse<T> response = executor.execute();
            if (response == null) {
                throw new AiEngineInvalidResponseException("Empty response from AI Engine");
            }
            if (!response.success()) {
                throw new AiEngineBadRequestException(response.message());
            }
            return response.data();
        } catch (RestClientResponseException ex) {
            throw new AiEngineInvalidResponseException("AI Engine returned unexpected status: " + ex.getStatusCode());
        } catch (AiEngineLimitExceededException ex) {
            throw ex;
        } catch (AiEngineException ex) {
            throw ex;
        } catch (Exception ex) {
            String msg = ex.getMessage() != null ? ex.getMessage().toLowerCase() : "";
            if (msg.contains("timeout") || msg.contains("timed out")) {
                throw new AiEngineTimeoutException("Timeout communicating with AI Engine");
            }
            throw new AiEngineUnavailableException("Error communicating with AI Engine: " + ex.getMessage());
        }
    }

    @FunctionalInterface
    private interface RequestExecutor<R> {
        R execute() throws Exception;
    }
}
