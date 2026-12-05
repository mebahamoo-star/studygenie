package com.studygenie.backend.service.ai;

import com.studygenie.backend.client.AiEngineClient;
import com.studygenie.backend.dto.ai.ParseResponseData;
import com.studygenie.backend.entity.SyllabusFile;
import com.studygenie.backend.repository.SyllabusFileRepository;
import com.studygenie.backend.service.port.SyllabusResultStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.time.LocalDateTime;

@Service
public class SyllabusService {
    private static final Logger log = LoggerFactory.getLogger(SyllabusService.class);

    private final AiEngineClient aiEngineClient;
    private final SyllabusResultStore resultStore;
    private final SyllabusFileRepository syllabusFileRepository;

    public SyllabusService(
            AiEngineClient aiEngineClient,
            SyllabusResultStore resultStore,
            SyllabusFileRepository syllabusFileRepository
    ) {
        this.aiEngineClient = aiEngineClient;
        this.resultStore = resultStore;
        this.syllabusFileRepository = syllabusFileRepository;
    }

    public ParseResponseData parseAndSave(MultipartFile file, Long courseId, String courseName, String languageHint) {
        ParseResponseData data = aiEngineClient.parseSyllabus(file, courseName, languageHint);
        if (resultStore != null) {
            resultStore.save(courseId, courseName, data);
        }
        if (courseId != null && file != null && !file.isEmpty()) {
            try {
                String originalName = file.getOriginalFilename() != null && !file.getOriginalFilename().isBlank()
                        ? file.getOriginalFilename().trim()
                        : "syllabus.pdf";
                SyllabusFile sf = syllabusFileRepository
                        .findByCourseIdAndFileNameIgnoreCase(courseId, originalName)
                        .orElseGet(SyllabusFile::new);
                sf.setCourseId(courseId);
                sf.setFileName(originalName);
                sf.setContentType(file.getContentType() != null ? file.getContentType() : "application/pdf");
                sf.setContent(file.getBytes());
                sf.setUploadedAt(LocalDateTime.now());
                syllabusFileRepository.save(sf);
            } catch (Exception ex) {
                log.warn("Failed to persist syllabus file bytes for course {}: {}", courseId, ex.getMessage());
            }
        }
        return data;
    }
}
