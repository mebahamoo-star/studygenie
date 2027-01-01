package com.studygenie.backend.service.cheatsheet;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.client.AiEngineClient;
import com.studygenie.backend.dto.ai.CheatSheetAiResponseData;
import com.studygenie.backend.dto.ai.GenerateCheatSheetsAiRequest;
import com.studygenie.backend.entity.CheatSheet;
import com.studygenie.backend.entity.CheatSheetGenerationLog;
import com.studygenie.backend.entity.Course;
import com.studygenie.backend.entity.Topic;
import com.studygenie.backend.entity.enums.CourseType;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.exception.ResourceNotFoundException;
import com.studygenie.backend.exception.TooManyRequestsException;
import com.studygenie.backend.repository.CheatSheetGenerationLogRepository;
import com.studygenie.backend.repository.CheatSheetRepository;
import com.studygenie.backend.repository.CourseRepository;
import com.studygenie.backend.repository.SyllabusRepository;
import com.studygenie.backend.repository.TopicRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class CheatSheetService {

    private static final ZoneId AMMAN_ZONE = ZoneId.of("Asia/Amman");
    private static final Set<String> VALID_TYPES = Set.of("FORMULAS", "COMPARISON", "TERMS", "STEPS");

    private final CourseRepository courseRepository;
    private final TopicRepository topicRepository;
    private final CheatSheetRepository cheatSheetRepository;
    private final CheatSheetGenerationLogRepository logRepository;
    private final AiEngineClient aiEngineClient;
    private final ObjectMapper objectMapper;
    private final int dailyGenerationLimit;
    private SyllabusRepository syllabusRepository;

    @org.springframework.beans.factory.annotation.Autowired
    public CheatSheetService(
            CourseRepository courseRepository,
            TopicRepository topicRepository,
            CheatSheetRepository cheatSheetRepository,
            CheatSheetGenerationLogRepository logRepository,
            AiEngineClient aiEngineClient,
            ObjectMapper objectMapper,
            @Value("${cheat-sheets.daily-generation-limit:15}") int dailyGenerationLimit,
            SyllabusRepository syllabusRepository) {
        this(courseRepository, topicRepository, cheatSheetRepository, logRepository, aiEngineClient, objectMapper, dailyGenerationLimit);
        this.syllabusRepository = syllabusRepository;
    }

    public CheatSheetService(
            CourseRepository courseRepository,
            TopicRepository topicRepository,
            CheatSheetRepository cheatSheetRepository,
            CheatSheetGenerationLogRepository logRepository,
            AiEngineClient aiEngineClient,
            ObjectMapper objectMapper,
            @Value("${cheat-sheets.daily-generation-limit:15}") int dailyGenerationLimit) {
        this.courseRepository = courseRepository;
        this.topicRepository = topicRepository;
        this.cheatSheetRepository = cheatSheetRepository;
        this.logRepository = logRepository;
        this.aiEngineClient = aiEngineClient;
        this.objectMapper = objectMapper;
        this.dailyGenerationLimit = dailyGenerationLimit > 0 ? dailyGenerationLimit : 15;
    }

    public record CheatSheetRowDto(
            List<String> cells,
            Long sourceTopicId,
            String sourceTopicTitle
    ) {}

    public record CheatSheetDto(
            Long id,
            Long courseId,
            String chapterId,
            Integer chapterNumber,
            String chapterTitle,
            String contentHash,
            String tableType,
            String title,
            List<String> columns,
            List<CheatSheetRowDto> rows,
            List<Long> sourceTopicIds,
            boolean pinned,
            Map<String, String> selfTestResults,
            String modelUsed,
            LocalDateTime createdAt,
            LocalDateTime updatedAt
    ) {}

    public record CheatSheetListDto(
            List<CheatSheetDto> sheets,
            List<String> suggestedTypes,
            long dailyUsed,
            int dailyLimit,
            boolean cached
    ) {}

    public record GenerateRequest(
            String chapterId,
            Integer chapterNumber,
            String chapterTitle,
            List<Long> topicIds,
            List<String> tableTypes,
            String language,
            Boolean forceRegenerate
    ) {}

    public record UpdateRequest(
            String title,
            Boolean pinned,
            List<String> columns,
            List<CheatSheetRowDto> rows,
            Map<String, String> selfTestResults
    ) {}

    public List<String> defaultTypesForCourse(CourseType courseType) {
        if (courseType == CourseType.PROBLEM_SOLVING) {
            return List.of("FORMULAS", "STEPS");
        }
        if (courseType == CourseType.MIXED) {
            return List.of("FORMULAS", "COMPARISON");
        }
        return List.of("COMPARISON", "TERMS");
    }

    @Transactional(readOnly = true)
    public CheatSheetListDto listForCourse(Long courseId, Long userId) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        com.studygenie.backend.entity.Syllabus syl = syllabusRepository != null ? syllabusRepository.findByCourseId(course.getId()).orElse(null) : null;
        List<Topic> allTopics = (syl != null)
                ? topicRepository.findBySyllabusId(syl.getId())
                : List.of();
        Map<Long, String> topicTitleMap = toTopicTitleMap(allTopics);

        List<CheatSheetDto> dtos = cheatSheetRepository
                .findByCourseIdAndStudentIdOrderByPinnedDescUpdatedAtDesc(courseId, userId)
                .stream()
                .map(cs -> toDto(cs, topicTitleMap))
                .collect(Collectors.toList());

        long used = logRepository.countByStudentIdAndGeneratedDate(userId, LocalDate.now(AMMAN_ZONE));
        return new CheatSheetListDto(
                dtos,
                defaultTypesForCourse(course.getEffectiveCourseType()),
                used,
                dailyGenerationLimit,
                false
        );
    }

    @Transactional
    public CheatSheetListDto generate(Long courseId, Long userId, GenerateRequest req) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        com.studygenie.backend.entity.Syllabus syl = syllabusRepository != null ? syllabusRepository.findByCourseId(course.getId()).orElse(null) : null;
        if (syl == null) {
            throw new BadRequestException("This course has no stored syllabus topics yet. Upload chapters first.");
        }

        List<Topic> storedTopics = topicRepository.findBySyllabusId(syl.getId());
        if (storedTopics.isEmpty()) {
            throw new BadRequestException("No stored topics found for this course.");
        }

        List<Topic> selectedTopics = filterStoredTopics(storedTopics, req != null ? req.topicIds() : null);
        if (selectedTopics.isEmpty()) {
            throw new BadRequestException("None of the requested topics were found in stored syllabus topics.");
        }

        Map<Long, String> topicTitleMap = toTopicTitleMap(storedTopics);
        String contentHash = computeContentHash(selectedTopics);
        List<String> requestedTypes = resolveRequestedTypes(
                req != null ? req.tableTypes() : null,
                course.getEffectiveCourseType()
        );

        boolean force = req != null && Boolean.TRUE.equals(req.forceRegenerate());
        List<CheatSheet> cachedForHash = cheatSheetRepository
                .findByCourseIdAndStudentIdAndContentHash(courseId, userId, contentHash);

        Map<String, CheatSheet> cachedByType = new LinkedHashMap<>();
        for (CheatSheet cs : cachedForHash) {
            cachedByType.putIfAbsent(cs.getTableType().toUpperCase(Locale.ROOT), cs);
        }

        List<String> missingTypes = force
                ? requestedTypes
                : requestedTypes.stream().filter(t -> !cachedByType.containsKey(t)).collect(Collectors.toList());

        boolean usedCacheOnly = missingTypes.isEmpty();
        List<CheatSheetDto> resultDtos = new ArrayList<>();

        if (!usedCacheOnly) {
            LocalDate todayAmman = LocalDate.now(AMMAN_ZONE);
            long usedToday = logRepository.countByStudentIdAndGeneratedDate(userId, todayAmman);
            if (usedToday >= dailyGenerationLimit) {
                throw new TooManyRequestsException(
                        "Daily cheat sheet generation limit reached (" + dailyGenerationLimit + "/day). Try again tomorrow or review your saved tables.",
                        "CHEAT_SHEET_DAILY_LIMIT"
                );
            }

            String chapterTitle = (req != null && req.chapterTitle() != null && !req.chapterTitle().isBlank())
                    ? req.chapterTitle().trim()
                    : selectedTopics.get(0).getChapterTitle();

            GenerateCheatSheetsAiRequest aiRequest = GenerateCheatSheetsAiRequest.builder()
                    .courseName(course.getName())
                    .courseType(course.getEffectiveCourseType().name())
                    .chapterTitle(chapterTitle)
                    .language((req != null && req.language() != null && !req.language().isBlank()) ? req.language() : "auto")
                    .tableTypes(missingTypes)
                    .topics(selectedTopics.stream().map(this::toAiTopicInput).collect(Collectors.toList()))
                    .build();

            CheatSheetAiResponseData aiData = aiEngineClient.generateCheatSheets(aiRequest, userId, courseId);
            if (aiData == null || aiData.tables() == null || aiData.tables().isEmpty()) {
                throw new BadRequestException("AI Engine did not return any cheat sheet tables.");
            }

            String modelUsed = aiData.meta() != null && aiData.meta().model() != null
                    ? aiData.meta().model()
                    : "claude-haiku-4-5-20251001";
            LocalDateTime now = LocalDateTime.now();

            for (CheatSheetAiResponseData.TableItem tbl : aiData.tables()) {
                String normType = normalizeType(tbl.type());
                CheatSheet entity = cachedByType.get(normType);
                if (entity == null || !force) {
                    if (entity == null) {
                        entity = CheatSheet.builder()
                                .courseId(courseId)
                                .studentId(userId)
                                .pinned(false)
                                .selfTestResultsJson("{}")
                                .createdAt(now)
                                .build();
                    }
                }
                entity.setChapterId(req != null ? req.chapterId() : null);
                entity.setChapterNumber(req != null ? req.chapterNumber() : null);
                entity.setChapterTitle(chapterTitle);
                entity.setContentHash(contentHash);
                entity.setTableType(normType);
                entity.setTitle(tbl.title() != null && !tbl.title().isBlank() ? tbl.title().trim() : normType + " Review");
                entity.setColumnsJson(writeJson(tbl.columns() != null ? tbl.columns() : List.of()));

                List<CheatSheetRowDto> groundedRows = groundRows(tbl.rows(), selectedTopics, topicTitleMap);
                entity.setRowsJson(writeJson(groundedRows));

                List<Long> sourceIds = resolveSourceTopicIds(groundedRows, tbl.sourceTopicIds(), selectedTopics);
                entity.setSourceTopicIdsJson(writeJson(sourceIds));
                entity.setModelUsed(modelUsed);
                entity.setUpdatedAt(now);

                CheatSheet saved = cheatSheetRepository.save(entity);
                cachedByType.put(normType, saved);
            }

            logRepository.save(CheatSheetGenerationLog.builder()
                    .studentId(userId)
                    .courseId(courseId)
                    .contentHash(contentHash)
                    .generatedDate(todayAmman)
                    .tablesCount(aiData.tables().size())
                    .createdAt(now)
                    .build());
        }

        for (String rType : requestedTypes) {
            CheatSheet cs = cachedByType.get(rType);
            if (cs != null) {
                resultDtos.add(toDto(cs, topicTitleMap));
            }
        }
        long totalUsed = logRepository.countByStudentIdAndGeneratedDate(userId, LocalDate.now(AMMAN_ZONE));
        return new CheatSheetListDto(
                resultDtos,
                defaultTypesForCourse(course.getEffectiveCourseType()),
                totalUsed,
                dailyGenerationLimit,
                usedCacheOnly
        );
    }

    @Transactional
    public CheatSheetDto update(Long courseId, Long sheetId, Long userId, UpdateRequest req) {
        CheatSheet sheet = cheatSheetRepository.findByIdAndCourseIdAndStudentId(sheetId, courseId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Cheat sheet not found"));
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        com.studygenie.backend.entity.Syllabus syl = syllabusRepository != null ? syllabusRepository.findByCourseId(course.getId()).orElse(null) : null;
        List<Topic> storedTopics = (syl != null)
                ? topicRepository.findBySyllabusId(syl.getId())
                : List.of();
        Map<Long, String> topicTitleMap = toTopicTitleMap(storedTopics);

        if (req != null) {
            if (req.title() != null && !req.title().isBlank()) {
                sheet.setTitle(req.title().trim());
            }
            if (req.pinned() != null) {
                sheet.setPinned(req.pinned());
            }
            if (req.columns() != null && !req.columns().isEmpty()) {
                sheet.setColumnsJson(writeJson(req.columns()));
            }
            if (req.rows() != null) {
                sheet.setRowsJson(writeJson(req.rows()));
            }
            if (req.selfTestResults() != null) {
                sheet.setSelfTestResultsJson(writeJson(req.selfTestResults()));
            }
        }
        sheet.setUpdatedAt(LocalDateTime.now());
        return toDto(cheatSheetRepository.save(sheet), topicTitleMap);
    }

    @Transactional
    public CheatSheetDto regenerateOne(Long courseId, Long sheetId, Long userId) {
        CheatSheet sheet = cheatSheetRepository.findByIdAndCourseIdAndStudentId(sheetId, courseId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Cheat sheet not found"));
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new ResourceNotFoundException("Course not found"));
        com.studygenie.backend.entity.Syllabus syl = syllabusRepository != null ? syllabusRepository.findByCourseId(course.getId()).orElse(null) : null;
        if (syl == null) {
            throw new BadRequestException("Course syllabus not found.");
        }
        List<Topic> allTopics = topicRepository.findBySyllabusId(syl.getId());
        List<Long> storedIds = readLongList(sheet.getSourceTopicIdsJson());
        List<Topic> chapterTopics = filterStoredTopics(allTopics, storedIds);
        if (chapterTopics.isEmpty()) {
            chapterTopics = allTopics;
        }
        if (chapterTopics.isEmpty()) {
            throw new BadRequestException("No stored topics found to regenerate this table.");
        }

        LocalDate todayAmman = LocalDate.now(AMMAN_ZONE);
        long usedToday = logRepository.countByStudentIdAndGeneratedDate(userId, todayAmman);
        if (usedToday >= dailyGenerationLimit) {
            throw new TooManyRequestsException(
                    "Daily cheat sheet generation limit reached (" + dailyGenerationLimit + "/day).",
                    "CHEAT_SHEET_DAILY_LIMIT"
            );
        }

        Map<Long, String> topicTitleMap = toTopicTitleMap(allTopics);
        String contentHash = computeContentHash(chapterTopics);
        GenerateCheatSheetsAiRequest aiRequest = GenerateCheatSheetsAiRequest.builder()
                .courseName(course.getName())
                .courseType(course.getEffectiveCourseType().name())
                .chapterTitle(sheet.getChapterTitle())
                .language("auto")
                .tableTypes(List.of(sheet.getTableType()))
                .topics(chapterTopics.stream().map(this::toAiTopicInput).collect(Collectors.toList()))
                .build();

        CheatSheetAiResponseData aiData = aiEngineClient.generateCheatSheets(aiRequest, userId, courseId);
        if (aiData == null || aiData.tables() == null || aiData.tables().isEmpty()) {
            throw new BadRequestException("AI Engine failed to regenerate cheat sheet.");
        }

        CheatSheetAiResponseData.TableItem tbl = aiData.tables().get(0);
        LocalDateTime now = LocalDateTime.now();
        sheet.setContentHash(contentHash);
        sheet.setTitle(tbl.title() != null && !tbl.title().isBlank() ? tbl.title().trim() : sheet.getTitle());
        sheet.setColumnsJson(writeJson(tbl.columns() != null ? tbl.columns() : List.of()));
        List<CheatSheetRowDto> groundedRows = groundRows(tbl.rows(), chapterTopics, topicTitleMap);
        sheet.setRowsJson(writeJson(groundedRows));
        sheet.setSourceTopicIdsJson(writeJson(resolveSourceTopicIds(groundedRows, tbl.sourceTopicIds(), chapterTopics)));
        sheet.setSelfTestResultsJson("{}");
        sheet.setModelUsed(aiData.meta() != null && aiData.meta().model() != null ? aiData.meta().model() : sheet.getModelUsed());
        sheet.setUpdatedAt(now);

        CheatSheet saved = cheatSheetRepository.save(sheet);
        logRepository.save(CheatSheetGenerationLog.builder()
                .studentId(userId)
                .courseId(courseId)
                .contentHash(contentHash)
                .generatedDate(todayAmman)
                .tablesCount(1)
                .createdAt(now)
                .build());
        return toDto(saved, topicTitleMap);
    }

    @Transactional
    public void delete(Long courseId, Long sheetId, Long userId) {
        CheatSheet sheet = cheatSheetRepository.findByIdAndCourseIdAndStudentId(sheetId, courseId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Cheat sheet not found"));
        cheatSheetRepository.delete(sheet);
    }

    private List<Topic> filterStoredTopics(List<Topic> allTopics, List<Long> topicIds) {
        if (topicIds == null || topicIds.isEmpty()) {
            return allTopics;
        }
        Set<Long> wanted = new HashSet<>(topicIds);
        return allTopics.stream()
                .filter(t -> t.getId() != null && wanted.contains(t.getId()))
                .collect(Collectors.toList());
    }

    private Map<Long, String> toTopicTitleMap(List<Topic> topics) {
        Map<Long, String> map = new LinkedHashMap<>();
        for (Topic t : topics) {
            if (t.getId() != null) {
                map.put(t.getId(), t.getChapterTitle() != null ? t.getChapterTitle() : ("Topic " + t.getId()));
            }
        }
        return map;
    }

    private GenerateCheatSheetsAiRequest.TopicInputItem toAiTopicInput(Topic t) {
        List<String> keyPoints = new ArrayList<>();
        List<Map<String, String>> keyTerms = new ArrayList<>();
        if (t.getReviewDataJson() != null && !t.getReviewDataJson().isBlank()) {
            try {
                Map<String, Object> parsed = objectMapper.readValue(t.getReviewDataJson(), new TypeReference<>() {});
                if (parsed.get("keyPoints") instanceof List<?> kps) {
                    for (Object kp : kps) {
                        if (kp != null && !String.valueOf(kp).isBlank()) {
                            keyPoints.add(String.valueOf(kp).trim());
                        }
                    }
                }
                if (parsed.get("keyTerms") instanceof List<?> kts) {
                    for (Object kt : kts) {
                        if (kt instanceof Map<?, ?> m) {
                            Object termObj = m.get("term");
                            Object defObj = m.get("definition");
                            if (termObj != null && !String.valueOf(termObj).isBlank()) {
                                Map<String, String> entry = new LinkedHashMap<>();
                                entry.put("term", String.valueOf(termObj).trim());
                                entry.put("definition", defObj != null ? String.valueOf(defObj).trim() : "");
                                keyTerms.add(entry);
                            }
                        }
                    }
                }
            } catch (Exception ignored) {}
        }
        return GenerateCheatSheetsAiRequest.TopicInputItem.builder()
                .id(String.valueOf(t.getId()))
                .title(t.getChapterTitle())
                .contentExcerpt(t.getContentExcerpt() != null ? t.getContentExcerpt() : "")
                .keyPoints(keyPoints)
                .keyTerms(keyTerms)
                .build();
    }

    private List<String> resolveRequestedTypes(List<String> rawTypes, CourseType courseType) {
        if (rawTypes == null || rawTypes.isEmpty()) {
            return defaultTypesForCourse(courseType);
        }
        LinkedHashSet<String> out = new LinkedHashSet<>();
        for (String t : rawTypes) {
            String norm = normalizeType(t);
            if (VALID_TYPES.contains(norm)) {
                out.add(norm);
            }
        }
        return out.isEmpty() ? defaultTypesForCourse(courseType) : new ArrayList<>(out);
    }

    private String normalizeType(String raw) {
        if (raw == null) return "TERMS";
        String s = raw.trim().toUpperCase(Locale.ROOT).replace("-", "_").replace(" ", "_");
        return switch (s) {
            case "FORMULA", "FORMULAS" -> "FORMULAS";
            case "COMPARE", "COMPARISON", "CONTRAST" -> "COMPARISON";
            case "STEP", "STEPS", "PROCEDURE", "ALGORITHM" -> "STEPS";
            default -> "TERMS";
        };
    }

    private List<CheatSheetRowDto> groundRows(
            List<CheatSheetAiResponseData.RowItem> rawRows,
            List<Topic> selectedTopics,
            Map<Long, String> topicTitleMap) {
        Set<Long> validIds = selectedTopics.stream().map(Topic::getId).filter(Objects::nonNull).collect(Collectors.toSet());
        Long fallbackId = selectedTopics.get(0).getId();
        List<CheatSheetRowDto> rows = new ArrayList<>();
        if (rawRows != null) {
            for (CheatSheetAiResponseData.RowItem r : rawRows) {
                Long sid = null;
                if (r.sourceTopicId() != null && !r.sourceTopicId().isBlank()) {
                    try {
                        Long parsed = Long.valueOf(r.sourceTopicId().trim());
                        if (validIds.contains(parsed)) {
                            sid = parsed;
                        }
                    } catch (NumberFormatException ignored) {}
                }
                if (sid == null) {
                    sid = fallbackId;
                }
                String title = topicTitleMap.getOrDefault(sid, "Topic " + sid);
                rows.add(new CheatSheetRowDto(r.cells() != null ? r.cells() : List.of(), sid, title));
            }
        }
        return rows;
    }

    private List<Long> resolveSourceTopicIds(
            List<CheatSheetRowDto> rows,
            List<String> aiIds,
            List<Topic> selectedTopics) {
        LinkedHashSet<Long> out = new LinkedHashSet<>();
        for (CheatSheetRowDto row : rows) {
            if (row.sourceTopicId() != null) {
                out.add(row.sourceTopicId());
            }
        }
        if (out.isEmpty() && aiIds != null) {
            Set<Long> valid = selectedTopics.stream().map(Topic::getId).filter(Objects::nonNull).collect(Collectors.toSet());
            for (String s : aiIds) {
                try {
                    Long id = Long.valueOf(s.trim());
                    if (valid.contains(id)) out.add(id);
                } catch (Exception ignored) {}
            }
        }
        if (out.isEmpty() && !selectedTopics.isEmpty() && selectedTopics.get(0).getId() != null) {
            out.add(selectedTopics.get(0).getId());
        }
        return new ArrayList<>(out);
    }

    public String computeContentHash(List<Topic> topics) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            List<Topic> sorted = new ArrayList<>(topics);
            sorted.sort(Comparator.comparing(t -> t.getId() != null ? t.getId() : 0L));
            StringBuilder sb = new StringBuilder();
            for (Topic t : sorted) {
                sb.append(t.getId()).append("|")
                        .append(t.getChapterTitle() != null ? t.getChapterTitle() : "").append("|")
                        .append(t.getContentExcerpt() != null ? t.getContentExcerpt() : "").append("|")
                        .append(t.getReviewDataJson() != null ? t.getReviewDataJson() : "").append("\n");
            }
            byte[] digest = md.digest(sb.toString().getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (Exception e) {
            return String.valueOf(topics.size());
        }
    }

    private CheatSheetDto toDto(CheatSheet cs, Map<Long, String> topicTitleMap) {
        List<String> cols = readStringList(cs.getColumnsJson());
        List<CheatSheetRowDto> rows = readRows(cs.getRowsJson(), topicTitleMap);
        List<Long> sourceIds = readLongList(cs.getSourceTopicIdsJson());
        Map<String, String> selfTest = readSelfTestResults(cs.getSelfTestResultsJson());
        return new CheatSheetDto(
                cs.getId(),
                cs.getCourseId(),
                cs.getChapterId(),
                cs.getChapterNumber(),
                cs.getChapterTitle(),
                cs.getContentHash(),
                cs.getTableType(),
                cs.getTitle(),
                cols,
                rows,
                sourceIds,
                Boolean.TRUE.equals(cs.getPinned()),
                selfTest,
                cs.getModelUsed(),
                cs.getCreatedAt(),
                cs.getUpdatedAt()
        );
    }

    private String writeJson(Object obj) {
        try {
            return objectMapper.writeValueAsString(obj);
        } catch (Exception e) {
            return "[]";
        }
    }

    private List<String> readStringList(String json) {
        if (json == null || json.isBlank()) return List.of();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    private List<Long> readLongList(String json) {
        if (json == null || json.isBlank()) return List.of();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    private List<CheatSheetRowDto> readRows(String json, Map<Long, String> topicTitleMap) {
        if (json == null || json.isBlank()) return List.of();
        try {
            List<CheatSheetRowDto> raw = objectMapper.readValue(json, new TypeReference<>() {});
            List<CheatSheetRowDto> enriched = new ArrayList<>();
            for (CheatSheetRowDto r : raw) {
                String title = r.sourceTopicTitle();
                if ((title == null || title.isBlank()) && r.sourceTopicId() != null) {
                    title = topicTitleMap.getOrDefault(r.sourceTopicId(), "Topic " + r.sourceTopicId());
                }
                enriched.add(new CheatSheetRowDto(r.cells() != null ? r.cells() : List.of(), r.sourceTopicId(), title));
            }
            return enriched;
        } catch (Exception e) {
            return List.of();
        }
    }

    private Map<String, String> readSelfTestResults(String json) {
        if (json == null || json.isBlank()) return Map.of();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return Map.of();
        }
    }
}
