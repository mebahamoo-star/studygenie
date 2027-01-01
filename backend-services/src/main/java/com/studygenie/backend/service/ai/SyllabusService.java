package com.studygenie.backend.service.ai;

import com.studygenie.backend.client.AiEngineClient;
import com.studygenie.backend.dto.ai.ParseResponseData;
import com.studygenie.backend.entity.CourseMaterialChunk;
import com.studygenie.backend.entity.SyllabusFile;
import com.studygenie.backend.exception.ForbiddenException;
import com.studygenie.backend.repository.CourseMaterialChunkRepository;
import com.studygenie.backend.repository.SyllabusFileRepository;
import com.studygenie.backend.service.browse.CourseService;
import com.studygenie.backend.service.port.SyllabusResultStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.time.LocalDateTime;

@Service
public class SyllabusService {
    private static final Logger log = LoggerFactory.getLogger(SyllabusService.class);

    private final AiEngineClient aiEngineClient;
    private final SyllabusResultStore resultStore;
    private final SyllabusFileRepository syllabusFileRepository;
    private final CourseService courseService;
    @Autowired(required = false)
    private CourseMaterialChunkRepository materialChunkRepository;

    public SyllabusService(
            AiEngineClient aiEngineClient,
            SyllabusResultStore resultStore,
            SyllabusFileRepository syllabusFileRepository
    ) {
        this(aiEngineClient, resultStore, syllabusFileRepository, null);
    }

    @Autowired
    public SyllabusService(
            AiEngineClient aiEngineClient,
            SyllabusResultStore resultStore,
            SyllabusFileRepository syllabusFileRepository,
            CourseService courseService
    ) {
        this.aiEngineClient = aiEngineClient;
        this.resultStore = resultStore;
        this.syllabusFileRepository = syllabusFileRepository;
        this.courseService = courseService;
    }

    private static final long MAX_STORED_FILE_BYTES = 20L * 1024L * 1024L;

    public ParseResponseData parseAndSave(MultipartFile file, Long courseId, String courseName, String languageHint) {
        return parseAndSave(file, courseId, courseName, languageHint, null, true);
    }

    public ParseResponseData parseAndSave(
            MultipartFile file,
            Long courseId,
            String courseName,
            String languageHint,
            Long uploaderId,
            boolean isAdmin
    ) {
        if (courseId != null && courseService != null) {
            courseService.requireMemberOrAdmin(courseId, uploaderId, isAdmin);
        }

        String originalName = (file != null && file.getOriginalFilename() != null && !file.getOriginalFilename().isBlank())
                ? file.getOriginalFilename().trim()
                : "syllabus.pdf";
        MultipartFile effectiveFile = file;
        if (file != null && !file.isEmpty() && com.studygenie.backend.util.PptmSanitizer.isPptm(originalName)) {
            try {
                com.studygenie.backend.util.PptmSanitizer.SanitizedResult sanitized =
                        com.studygenie.backend.util.PptmSanitizer.sanitize(file.getBytes(), originalName);
                effectiveFile = com.studygenie.backend.util.PptmSanitizer.wrapAsMultipartFile(sanitized);
                originalName = sanitized.fileName();
                if (sanitized.macrosRemoved()) {
                    log.info("Removed macros from uploaded .pptm; storing cleaned file '{}'", originalName);
                }
            } catch (java.io.IOException e) {
                throw new com.studygenie.backend.exception.BadRequestException("Failed to read .pptm file: " + e.getMessage());
            }
        }

        if (courseId != null && file != null && !file.isEmpty()) {
            SyllabusFile existing = syllabusFileRepository
                    .findByCourseIdAndFileNameIgnoreCase(courseId, originalName)
                    .orElse(null);
            if (existing != null && existing.getUploadedById() != null
                    && !existing.getUploadedById().equals(uploaderId)) {
                boolean ownerOrAdmin = isAdmin || (courseService != null
                        && courseService.isCourseOwnerOrAdmin(courseId, uploaderId, false));
                if (!ownerOrAdmin) {
                    throw new ForbiddenException(
                            "A file named '" + originalName + "' was uploaded by another member. "
                                    + "Only the original uploader, course owner, or an admin can replace it.");
                }
            }
        }

        ParseResponseData data = aiEngineClient.parseSyllabus(effectiveFile, courseName, languageHint, uploaderId, courseId);
        Long resolvedCourseId = courseId;
        if (resultStore != null) {
            resolvedCourseId = resultStore.saveAndResolveCourseId(courseId, courseName, data);
        }
        boolean fileStored = false;
        Long storedSourceId = 0L;
        if (file != null && !file.isEmpty()) {
            if (resolvedCourseId == null) {
                log.error("Failed to persist syllabus file bytes for file '{}': no courseId resolved after parsing", originalName);
            } else if (file.getSize() > MAX_STORED_FILE_BYTES) {
                log.info("Skipping raw DB blob storage for course {} file '{}' ({} bytes > {} bytes); extracted chunks will be stored instead.",
                        resolvedCourseId, originalName, file.getSize(), MAX_STORED_FILE_BYTES);
            } else {
                try {
                    SyllabusFile sf = syllabusFileRepository
                            .findByCourseIdAndFileNameIgnoreCase(resolvedCourseId, originalName)
                            .orElseGet(SyllabusFile::new);
                    sf.setCourseId(resolvedCourseId);
                    sf.setFileName(originalName);
                    sf.setContentType(com.studygenie.backend.util.PptmSanitizer.inferContentType(originalName, effectiveFile.getContentType()));
                    sf.setContent(effectiveFile.getBytes());
                    if (uploaderId != null) {
                        sf.setUploadedById(uploaderId);
                    }
                    sf.setUploadedAt(LocalDateTime.now());
                    SyllabusFile saved = syllabusFileRepository.save(sf);
                    storedSourceId = saved.getId() != null ? saved.getId() : 0L;
                    fileStored = true;
                } catch (Exception ex) {
                    log.error("Failed to persist syllabus file bytes for course {} file '{}': {}",
                            resolvedCourseId, originalName, ex.getMessage(), ex);
                }
            }
        }
        if (resolvedCourseId != null && materialChunkRepository != null && data != null && data.chunks() != null && !data.chunks().isEmpty()) {
            try {
                String fileHash = (data.inputSha256() != null && !data.inputSha256().isBlank()) ? data.inputSha256() : "unknown";
                var existingChunks = materialChunkRepository
                        .findByCourseIdAndSourceTypeAndSourceIdAndFileHashOrderByChunkIndexAsc(
                                resolvedCourseId, "SYLLABUS", storedSourceId, fileHash);
                if (existingChunks.isEmpty()) {
                    for (ParseResponseData.DocumentChunkItem ch : data.chunks()) {
                        if (ch == null || ch.text() == null || ch.text().isBlank()) continue;
                        materialChunkRepository.save(CourseMaterialChunk.builder()
                                .courseId(resolvedCourseId)
                                .sourceType("SYLLABUS")
                                .sourceId(storedSourceId)
                                .sourceTitle(originalName)
                                .fileHash(fileHash)
                                .chunkIndex(ch.chunkIndex())
                                .pageNumber(ch.pageNumber())
                                .chunkText(ch.text())
                                .build());
                    }
                }
                if (!fileStored) {
                    fileStored = true;
                }
            } catch (Exception ex) {
                log.warn("Failed to persist extracted chunks for course {} file '{}': {}",
                        resolvedCourseId, originalName, ex.getMessage());
            }
        }
        return data != null ? data.withFileStored(fileStored) : null;
    }
}
