package com.studygenie.backend.service.browse;

import com.studygenie.backend.client.AiEngineClient;
import com.studygenie.backend.dto.ai.ParseResponseData;
import com.studygenie.backend.entity.SyllabusParseJob;
import com.studygenie.backend.entity.SyllabusParseJob.JobStatus;
import com.studygenie.backend.exception.AiEngineLimitExceededException;
import com.studygenie.backend.exception.AiEngineTimeoutException;
import com.studygenie.backend.exception.AiEngineUnavailableException;
import com.studygenie.backend.repository.SyllabusParseJobRepository;
import com.studygenie.backend.service.port.SyllabusResultStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;

@Service
public class CourseDraftAsyncRunner {

    private static final Logger log = LoggerFactory.getLogger(CourseDraftAsyncRunner.class);

    private final AiEngineClient aiEngineClient;
    private final SyllabusResultStore resultStore;
    private final SyllabusParseJobRepository jobRepository;

    public CourseDraftAsyncRunner(
            AiEngineClient aiEngineClient,
            SyllabusResultStore resultStore,
            SyllabusParseJobRepository jobRepository) {
        this.aiEngineClient = aiEngineClient;
        this.resultStore = resultStore;
        this.jobRepository = jobRepository;
    }

    @Async
    public void processDraftFileAsync(
            Long jobId,
            Long courseId,
            String courseName,
            byte[] fileBytes,
            String originalFileName,
            String contentType) {
        SyllabusParseJob job = jobRepository.findById(jobId).orElse(null);
        if (job == null) {
            log.warn("Draft parse job {} not found when async runner started for course {} file '{}'", jobId, courseId, originalFileName);
            return;
        }

        job.setStatus(JobStatus.ANALYZING);
        job.setProgress(35);
        job.setErrorMessage(null);
        jobRepository.save(job);

        MultipartFile inMemoryFile = new BytesMultipartFile(fileBytes, originalFileName, contentType);
        Exception lastEx = null;

        try {
            Long uploaderId = job.getUploaderId();
            ParseResponseData data = aiEngineClient.parseSyllabus(inMemoryFile, courseName, "auto", uploaderId, courseId);
            if (resultStore != null) {
                resultStore.saveAndResolveCourseId(courseId, courseName, data);
            }
            int topicCount = (data != null && data.topics() != null) ? data.topics().size() : 0;
            String suggestedType = (data != null && data.suggestedCourseType() != null && !data.suggestedCourseType().isBlank())
                    ? data.suggestedCourseType().trim().toUpperCase()
                    : "THEORY";

            SyllabusParseJob fresh = jobRepository.findById(jobId).orElse(job);
            fresh.setStatus(JobStatus.READY);
            fresh.setProgress(100);
            fresh.setTopicCount(topicCount);
            fresh.setSuggestedCourseType(suggestedType);
            fresh.setErrorMessage(null);
            jobRepository.save(fresh);
            return;
        } catch (Exception ex) {
            lastEx = ex;
        }

        String msg = lastEx != null && lastEx.getMessage() != null && !lastEx.getMessage().isBlank()
                ? lastEx.getMessage()
                : "Failed to analyze file";
        if (lastEx != null && isTransientRateOrBusyError(lastEx)) {
            msg = "AI service busy (rate limit). Please retry in a moment.";
        }
        log.warn("Draft parse job {} failed for course {} file '{}': {}", jobId, courseId, originalFileName, msg);
        SyllabusParseJob failed = jobRepository.findById(jobId).orElse(job);
        failed.setStatus(JobStatus.FAILED);
        failed.setProgress(0);
        failed.setErrorMessage(msg.length() > 490 ? msg.substring(0, 490) : msg);
        jobRepository.save(failed);
    }

    private boolean isTransientRateOrBusyError(Throwable ex) {
        if (ex instanceof AiEngineLimitExceededException) {
            return false;
        }
        if (ex instanceof AiEngineUnavailableException || ex instanceof AiEngineTimeoutException) {
            return true;
        }
        String msg = ex.getMessage() != null ? ex.getMessage().toLowerCase() : "";
        return msg.contains("429")
                || msg.contains("503")
                || msg.contains("rate limit")
                || msg.contains("too many requests")
                || msg.contains("service busy");
    }

    private static final class BytesMultipartFile implements MultipartFile {
        private final byte[] bytes;
        private final String fileName;
        private final String contentType;

        private BytesMultipartFile(byte[] bytes, String fileName, String contentType) {
            this.bytes = bytes != null ? bytes : new byte[0];
            this.fileName = fileName;
            this.contentType = contentType;
        }

        @Override public String getName() { return "file"; }
        @Override public String getOriginalFilename() { return fileName; }
        @Override public String getContentType() { return contentType; }
        @Override public boolean isEmpty() { return bytes.length == 0; }
        @Override public long getSize() { return bytes.length; }
        @Override public byte[] getBytes() { return bytes; }
        @Override public InputStream getInputStream() { return new ByteArrayInputStream(bytes); }
        @Override public void transferTo(File dest) throws IOException {
            Files.write(dest.toPath(), bytes);
        }
    }
}
