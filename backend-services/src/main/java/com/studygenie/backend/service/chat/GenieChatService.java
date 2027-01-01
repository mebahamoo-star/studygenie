package com.studygenie.backend.service.chat;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.client.AiEngineClient;
import com.studygenie.backend.dto.ai.ExtractMaterialTextAiResponse;
import com.studygenie.backend.dto.ai.GenieChatAiRequest;
import com.studygenie.backend.dto.ai.GenieChatAiResponseData;
import com.studygenie.backend.dto.chat.ChatEventDto;
import com.studygenie.backend.dto.chat.ChatMessageDto;
import com.studygenie.backend.dto.chat.GenieCitationDto;
import com.studygenie.backend.dto.chat.GenieQuotaDto;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.ChatMessageType;
import com.studygenie.backend.repository.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

@Service
public class GenieChatService {

    private static final Logger log = LoggerFactory.getLogger(GenieChatService.class);
    private static final ZoneId AMMAN_ZONE = ZoneId.of("Asia/Amman");
    private static final Pattern GENIE_TRIGGER_PATTERN =
            Pattern.compile("(?i)(?:^|\\s)@genie(?:\\b|(?=\\s|$|[.,!?:;]))");
    private static final Pattern STRIP_GENIE_PATTERN =
            Pattern.compile("(?i)(?:^|\\s)@genie(?:\\b|(?=\\s|$|[.,!?:;]))");

    public static final String STATUS_THINKING = "THINKING";
    public static final String STATUS_ANSWERED = "ANSWERED";
    public static final String STATUS_LIMIT_REACHED = "LIMIT_REACHED";
    public static final String STATUS_ERROR = "ERROR";

    private final ChatMessageRepository chatMessageRepository;
    private final CourseRepository courseRepository;
    private final SyllabusRepository syllabusRepository;
    private final TopicRepository topicRepository;
    private final PracticeFileRepository practiceFileRepository;
    private final SyllabusFileRepository syllabusFileRepository;
    private final CourseMaterialChunkRepository materialChunkRepository;
    private final GenieAnswerCacheRepository cacheRepository;
    private final GenieUsageLogRepository usageLogRepository;
    private final AiEngineClient aiEngineClient;
    private final SimpMessagingTemplate messagingTemplate;
    private final GenieAsyncWorker asyncWorker;
    private final ObjectMapper objectMapper;
    private final TransactionTemplate transactionTemplate;

    private final int userDailyLimit;
    private final int courseDailyLimit;
    private final int maxQuestionLength;
    private final BigDecimal monthlySpendCapUsd;
    private final BigDecimal costPer1kInputUsd;
    private final BigDecimal costPer1kOutputUsd;

    private final ConcurrentHashMap<Long, Semaphore> courseSemaphores = new ConcurrentHashMap<>();

    public GenieChatService(
            ChatMessageRepository chatMessageRepository,
            CourseRepository courseRepository,
            SyllabusRepository syllabusRepository,
            TopicRepository topicRepository,
            PracticeFileRepository practiceFileRepository,
            SyllabusFileRepository syllabusFileRepository,
            CourseMaterialChunkRepository materialChunkRepository,
            GenieAnswerCacheRepository cacheRepository,
            GenieUsageLogRepository usageLogRepository,
            AiEngineClient aiEngineClient,
            SimpMessagingTemplate messagingTemplate,
            GenieAsyncWorker asyncWorker,
            ObjectMapper objectMapper,
            TransactionTemplate transactionTemplate,
            @Value("${app.genie.user-daily-limit:10}") int userDailyLimit,
            @Value("${app.genie.course-daily-limit:50}") int courseDailyLimit,
            @Value("${app.genie.max-question-length:500}") int maxQuestionLength,
            @Value("${app.genie.monthly-spend-cap-usd:25.00}") BigDecimal monthlySpendCapUsd,
            @Value("${app.genie.cost-per-1k-input-usd:0.00025}") BigDecimal costPer1kInputUsd,
            @Value("${app.genie.cost-per-1k-output-usd:0.00125}") BigDecimal costPer1kOutputUsd) {
        this.chatMessageRepository = chatMessageRepository;
        this.courseRepository = courseRepository;
        this.syllabusRepository = syllabusRepository;
        this.topicRepository = topicRepository;
        this.practiceFileRepository = practiceFileRepository;
        this.syllabusFileRepository = syllabusFileRepository;
        this.materialChunkRepository = materialChunkRepository;
        this.cacheRepository = cacheRepository;
        this.usageLogRepository = usageLogRepository;
        this.aiEngineClient = aiEngineClient;
        this.messagingTemplate = messagingTemplate;
        this.asyncWorker = asyncWorker;
        this.objectMapper = objectMapper;
        this.transactionTemplate = transactionTemplate;
        this.userDailyLimit = Math.max(1, userDailyLimit);
        this.courseDailyLimit = Math.max(1, courseDailyLimit);
        this.maxQuestionLength = Math.max(50, maxQuestionLength);
        this.monthlySpendCapUsd = monthlySpendCapUsd != null ? monthlySpendCapUsd : new BigDecimal("25.00");
        this.costPer1kInputUsd = costPer1kInputUsd != null ? costPer1kInputUsd : new BigDecimal("0.00025");
        this.costPer1kOutputUsd = costPer1kOutputUsd != null ? costPer1kOutputUsd : new BigDecimal("0.00125");
    }

    public static boolean containsGenieTrigger(String content) {
        return content != null && GENIE_TRIGGER_PATTERN.matcher(content).find();
    }

    public static String stripGenieMention(String content) {
        if (content == null) {
            return "";
        }
        return STRIP_GENIE_PATTERN.matcher(content).replaceAll(" ").replaceAll("\\s+", " ").trim();
    }

    public static String normalizeQuestionForCache(String cleanQuestion) {
        if (cleanQuestion == null) {
            return "";
        }
        String norm = cleanQuestion.toLowerCase(Locale.ROOT)
                .replaceAll("[\\u064B-\\u065F\\u0670]", "")
                .replaceAll("[أإآ]", "ا")
                .replace('ة', 'ه')
                .replace('ى', 'ي')
                .replaceAll("[?!.,:;؟،\"']+", " ")
                .replaceAll("\\s+", " ")
                .trim();
        return norm;
    }

    public GenieQuotaDto getQuota(Long userId) {
        LocalDate today = LocalDate.now(AMMAN_ZONE);
        long used = userId != null ? usageLogRepository.countDailyBillableByUser(userId, today) : 0L;
        long remaining = Math.max(0L, userDailyLimit - used);
        return new GenieQuotaDto(used, userDailyLimit, remaining);
    }

    public ChatMessage createAndDispatchPlaceholder(Course course, ChatMessage userMessage, Long triggerUserId) {
        Long threadParentId = userMessage.getParentId() != null ? userMessage.getParentId() : userMessage.getId();
        ChatMessage botMsg = chatMessageRepository.save(ChatMessage.builder()
                .course(course)
                .sender(null)
                .content("Genie is thinking...")
                .parentId(threadParentId)
                .topic(userMessage.getTopic())
                .type(ChatMessageType.BOT)
                .isAnswer(false)
                .pinned(false)
                .botStatus(STATUS_THINKING)
                .triggerMessageId(userMessage.getId())
                .build());

        ChatMessageDto dto = toBotDto(botMsg);
        broadcastEvent(course.getId(), new ChatEventDto(
                "MESSAGE_CREATED",
                dto,
                dto.id(),
                dto.parentId(),
                null,
                null,
                null
        ));

        Long botMessageId = botMsg.getId();
        Long courseId = course.getId();
        String rawQuestion = userMessage.getContent();
        Long topicId = userMessage.getTopic() != null ? userMessage.getTopic().getId() : null;

        dispatchAfterCommit(() -> processGenieQuestion(courseId, botMessageId, triggerUserId, rawQuestion, topicId));
        return botMsg;
    }

    public ChatMessageDto retryBotMessage(Long courseId, ChatMessage botMessage, Long triggerUserId) {
        ChatMessage trigger = botMessage.getTriggerMessageId() != null
                ? chatMessageRepository.findByIdAndCourseId(botMessage.getTriggerMessageId(), courseId).orElse(null)
                : null;
        if (trigger == null && botMessage.getParentId() != null) {
            trigger = chatMessageRepository.findByIdAndCourseId(botMessage.getParentId(), courseId).orElse(null);
        }
        String rawQuestion = trigger != null ? trigger.getContent() : "";
        Long topicId = trigger != null && trigger.getTopic() != null
                ? trigger.getTopic().getId()
                : (botMessage.getTopic() != null ? botMessage.getTopic().getId() : null);

        botMessage.setContent("Genie is thinking...");
        botMessage.setBotStatus(STATUS_THINKING);
        botMessage.setCachedFromAt(null);
        botMessage.setCitationsJson(null);
        ChatMessage saved = chatMessageRepository.save(botMessage);

        ChatMessageDto dto = toBotDto(saved);
        broadcastEvent(courseId, new ChatEventDto(
                "MESSAGE_UPDATED",
                dto,
                dto.id(),
                dto.parentId(),
                null,
                null,
                null
        ));

        Long botMessageId = saved.getId();
        dispatchAfterCommit(() -> processGenieQuestion(courseId, botMessageId, triggerUserId, rawQuestion, topicId));
        return dto;
    }

    private void dispatchAfterCommit(Runnable task) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    asyncWorker.dispatch(task);
                }
            });
        } else {
            asyncWorker.dispatch(task);
        }
    }

    public void processGenieQuestion(
            Long courseId,
            Long botMessageId,
            Long userId,
            String rawQuestion,
            Long focusTopicId) {
        long startMs = System.currentTimeMillis();
        try {
            String cleanQuestion = stripGenieMention(rawQuestion);
            if (cleanQuestion.isBlank()) {
                updateBotMessage(courseId, botMessageId,
                        "Ask a question after @Genie (for example: \"@Genie explain this formula\").",
                        STATUS_LIMIT_REACHED, List.of(), null);
                return;
            }
            if (cleanQuestion.length() > maxQuestionLength) {
                updateBotMessage(courseId, botMessageId,
                        "Please keep @Genie questions under " + maxQuestionLength + " characters.",
                        STATUS_LIMIT_REACHED, List.of(), null);
                return;
            }

            Course course = courseRepository.findById(courseId).orElse(null);
            if (course == null || course.isDeleted()) {
                updateBotMessage(courseId, botMessageId, "Genie is busy, try again", STATUS_ERROR, List.of(), null);
                return;
            }

            Syllabus syllabus = syllabusRepository.findByCourseId(courseId).orElse(null);
            List<Topic> storedTopics = (syllabus != null)
                    ? topicRepository.findBySyllabusId(syllabus.getId())
                    : List.of();
            storedTopics = storedTopics.stream()
                    .sorted(Comparator.comparing((Topic t) -> t.getOrderIndex() != null ? t.getOrderIndex() : Integer.MAX_VALUE)
                            .thenComparing(t -> t.getId() != null ? t.getId() : Long.MAX_VALUE))
                    .toList();

            Map<Long, Integer> chapterNumberByTopicId = new LinkedHashMap<>();
            for (int i = 0; i < storedTopics.size(); i++) {
                Topic t = storedTopics.get(i);
                if (t.getId() != null) {
                    int chapNum = (t.getOrderIndex() != null && t.getOrderIndex() > 0) ? t.getOrderIndex() : (i + 1);
                    chapterNumberByTopicId.put(t.getId(), chapNum);
                }
            }

            List<GenieChatAiRequest.TopicContextItem> topicInputs = new ArrayList<>();
            for (Topic t : storedTopics) {
                topicInputs.add(toTopicContext(t, chapterNumberByTopicId.getOrDefault(t.getId(), 1)));
            }
            List<GenieChatAiRequest.MaterialChunkItem> materialChunks = loadCourseMaterialChunks(courseId, userId);

            String topicScope = focusTopicId != null ? ("TOPIC:" + focusTopicId) : "ALL";
            String normalizedQ = normalizeQuestionForCache(cleanQuestion);
            String normalizedQuestionHash = sha256(normalizedQ);
            String contentHash = computeScopedContentHash(topicInputs, materialChunks, focusTopicId);

            Optional<GenieAnswerCache> cachedOpt = cacheRepository
                    .findByCourseIdAndTopicScopeAndNormalizedQuestionHashAndContentHash(
                            courseId, topicScope, normalizedQuestionHash, contentHash);
            if (cachedOpt.isPresent()) {
                GenieAnswerCache cached = cachedOpt.get();
                List<GenieCitationDto> citations = parseCitationsJson(cached.getCitationsJson());
                long latency = System.currentTimeMillis() - startMs;
                saveUsageLog(courseId, userId, 0, 0, latency, true, null);
                log.info("genie_call course_id={} user_id={} tokens=0 latency_ms={} cache_hit=true error=none",
                        courseId, userId, latency);
                updateBotMessage(courseId, botMessageId, cached.getAnswerContent(), STATUS_ANSWERED, citations, cached.getCreatedAt());
                return;
            }

            LocalDate today = LocalDate.now(AMMAN_ZONE);
            long userUsedToday = usageLogRepository.countDailyBillableByUser(userId, today);
            if (userUsedToday >= userDailyLimit) {
                updateBotMessage(courseId, botMessageId,
                        "You've used today's Genie questions",
                        STATUS_LIMIT_REACHED, List.of(), null);
                return;
            }

            long courseUsedToday = usageLogRepository.countDailyBillableByCourse(courseId, today);
            if (courseUsedToday >= courseDailyLimit) {
                updateBotMessage(courseId, botMessageId,
                        "You've used today's Genie questions for this course. Try posting in Q&A!",
                        STATUS_LIMIT_REACHED, List.of(), null);
                return;
            }

            LocalDateTime monthStart = today.withDayOfMonth(1).atStartOfDay();
            BigDecimal monthlySpend = usageLogRepository.sumSpendSince(monthStart);
            if (monthlySpend != null && monthlySpend.compareTo(monthlySpendCapUsd) >= 0) {
                updateBotMessage(courseId, botMessageId,
                        "You've used today's Genie questions",
                        STATUS_LIMIT_REACHED, List.of(), null);
                return;
            }

            Semaphore courseLock = courseSemaphores.computeIfAbsent(courseId, id -> new Semaphore(1));
            boolean acquired = courseLock.tryAcquire(25, TimeUnit.SECONDS);
            if (!acquired) {
                long latency = System.currentTimeMillis() - startMs;
                saveUsageLog(courseId, userId, 0, 0, latency, false, "CONCURRENCY_TIMEOUT");
                log.warn("genie_call course_id={} user_id={} tokens=0 latency_ms={} cache_hit=false error=CONCURRENCY_TIMEOUT",
                        courseId, userId, latency);
                updateBotMessage(courseId, botMessageId, "Genie is busy, try again", STATUS_ERROR, List.of(), null);
                return;
            }

            GenieChatAiResponseData aiRes;
            try {
                GenieChatAiRequest aiReq = GenieChatAiRequest.builder()
                        .courseId(courseId)
                        .courseName(course.getName())
                        .courseType(course.getEffectiveCourseType().name())
                        .question(cleanQuestion)
                        .focusTopicId(focusTopicId != null ? String.valueOf(focusTopicId) : null)
                        .topics(topicInputs)
                        .materialChunks(materialChunks)
                        .build();
                aiRes = aiEngineClient.askGenie(aiReq, userId, courseId);
            } finally {
                courseLock.release();
            }

            if (aiRes == null || aiRes.answer() == null || aiRes.answer().isBlank()) {
                long latency = System.currentTimeMillis() - startMs;
                saveUsageLog(courseId, userId, 0, 0, latency, false, "EMPTY_RESPONSE");
                updateBotMessage(courseId, botMessageId, "Genie is busy, try again", STATUS_ERROR, List.of(), null);
                return;
            }

            List<GenieCitationDto> groundedCitations = groundCitations(aiRes.citations(), chapterNumberByTopicId);
            String citationsJson = writeCitationsJson(groundedCitations);
            int promptTokens = aiRes.meta() != null && aiRes.meta().usage() != null ? aiRes.meta().usage().promptTokens() : 0;
            int outputTokens = aiRes.meta() != null && aiRes.meta().usage() != null ? aiRes.meta().usage().outputTokens() : 0;
            long latency = System.currentTimeMillis() - startMs;

            try {
                cacheRepository.save(GenieAnswerCache.builder()
                        .courseId(courseId)
                        .topicScope(topicScope)
                        .normalizedQuestionHash(normalizedQuestionHash)
                        .contentHash(contentHash)
                        .answerContent(aiRes.answer().trim())
                        .citationsJson(citationsJson)
                        .inMaterial(aiRes.inMaterial())
                        .build());
            } catch (DataIntegrityViolationException ignored) {
                // Concurrent identical question already cached
            }

            saveUsageLog(courseId, userId, promptTokens, outputTokens, latency, false, null);
            log.info("genie_call course_id={} user_id={} tokens={} latency_ms={} cache_hit=false error=none",
                    courseId, userId, (promptTokens + outputTokens), latency);

            updateBotMessage(courseId, botMessageId, aiRes.answer().trim(), STATUS_ANSWERED, groundedCitations, null);
        } catch (Exception ex) {
            long latency = System.currentTimeMillis() - startMs;
            String errCode = ex.getClass().getSimpleName();
            saveUsageLog(courseId, userId, 0, 0, latency, false, errCode);
            log.warn("genie_call course_id={} user_id={} tokens=0 latency_ms={} cache_hit=false error={}",
                    courseId, userId, latency, errCode);
            updateBotMessage(courseId, botMessageId, "Genie is busy, try again", STATUS_ERROR, List.of(), null);
        }
    }

    protected void updateBotMessage(
            Long courseId,
            Long botMessageId,
            String content,
            String botStatus,
            List<GenieCitationDto> citations,
            LocalDateTime cachedFromAt) {
        ChatMessageDto dto = transactionTemplate.execute(status -> {
            ChatMessage msg = chatMessageRepository.findByIdAndCourseIdWithTopic(botMessageId, courseId).orElse(null);
            if (msg == null || msg.isDeleted()) {
                return null;
            }
            msg.setContent(content);
            msg.setBotStatus(botStatus);
            msg.setCitationsJson(writeCitationsJson(citations));
            msg.setCachedFromAt(cachedFromAt);
            ChatMessage saved = chatMessageRepository.save(msg);
            return toBotDto(saved);
        });
        if (dto == null) {
            return;
        }
        broadcastEvent(courseId, new ChatEventDto(
                "MESSAGE_UPDATED",
                dto,
                dto.id(),
                dto.parentId(),
                null,
                null,
                null
        ));
    }

    private List<GenieChatAiRequest.MaterialChunkItem> loadCourseMaterialChunks(Long courseId, Long userId) {
        List<GenieChatAiRequest.MaterialChunkItem> items = new ArrayList<>();

        // Extract and cache uploaded PracticeFiles on first use
        for (PracticeFile pf : practiceFileRepository.findByCourseIdOrderByUploadedAtDesc(courseId)) {
            if (pf.getContent() == null || pf.getContent().length == 0) {
                continue;
            }
            String fileHash = sha256Bytes(pf.getContent());
            List<CourseMaterialChunk> cached = materialChunkRepository
                    .findByCourseIdAndSourceTypeAndSourceIdAndFileHashOrderByChunkIndexAsc(
                            courseId, "PRACTICE", pf.getId(), fileHash);
            if (cached.isEmpty()) {
                cached = extractAndPersistChunks(courseId, userId, "PRACTICE", pf.getId(),
                        pf.getTitle() != null ? pf.getTitle() : pf.getFileName(),
                        pf.getFileName(), pf.getContent(), fileHash, pf.getLinkedTopicIdsJson());
            }
            for (CourseMaterialChunk c : cached) {
                items.add(GenieChatAiRequest.MaterialChunkItem.builder()
                        .sourceType(c.getSourceType())
                        .sourceTitle(c.getSourceTitle())
                        .topicIds(parseTopicIdStrings(c.getLinkedTopicIdsJson()))
                        .text(c.getChunkText())
                        .build());
            }
        }

        // Extract and cache uploaded SyllabusFile on first use
        syllabusFileRepository.findFirstByCourseIdOrderByUploadedAtDesc(courseId).ifPresent(sf -> {
            if (sf.getContent() != null && sf.getContent().length > 0) {
                String fileHash = sha256Bytes(sf.getContent());
                List<CourseMaterialChunk> cached = materialChunkRepository
                        .findByCourseIdAndSourceTypeAndSourceIdAndFileHashOrderByChunkIndexAsc(
                                courseId, "SYLLABUS", sf.getId(), fileHash);
                if (cached.isEmpty()) {
                    cached = extractAndPersistChunks(courseId, userId, "SYLLABUS", sf.getId(),
                            sf.getFileName(), sf.getFileName(), sf.getContent(), fileHash, null);
                }
                for (CourseMaterialChunk c : cached) {
                    items.add(GenieChatAiRequest.MaterialChunkItem.builder()
                            .sourceType(c.getSourceType())
                            .sourceTitle(c.getSourceTitle())
                            .topicIds(List.of())
                            .text(c.getChunkText())
                            .build());
                }
            }
        });

        return items;
    }

    private List<CourseMaterialChunk> extractAndPersistChunks(
            Long courseId,
            Long userId,
            String sourceType,
            Long sourceId,
            String sourceTitle,
            String fileName,
            byte[] bytes,
            String fileHash,
            String linkedTopicIdsJson) {
        try {
            ExtractMaterialTextAiResponse res = aiEngineClient.extractMaterialText(bytes, fileName, userId, courseId);
            if (res == null || res.chunks() == null || res.chunks().isEmpty()) {
                return List.of();
            }
            List<CourseMaterialChunk> saved = new ArrayList<>();
            if (res.chunkItems() != null && !res.chunkItems().isEmpty()) {
                for (ExtractMaterialTextAiResponse.ChunkItem item : res.chunkItems()) {
                    if (item != null && item.text() != null && !item.text().isBlank()) {
                        saved.add(materialChunkRepository.save(CourseMaterialChunk.builder()
                                .courseId(courseId)
                                .sourceType(sourceType)
                                .sourceId(sourceId)
                                .sourceTitle(sourceTitle != null ? sourceTitle : "Material")
                                .fileHash(fileHash)
                                .linkedTopicIdsJson(linkedTopicIdsJson)
                                .chunkIndex(item.chunkIndex())
                                .pageNumber(item.pageNumber())
                                .chunkText(item.text())
                                .build()));
                    }
                }
            } else {
                for (int i = 0; i < res.chunks().size(); i++) {
                    String txt = res.chunks().get(i);
                    if (txt != null && !txt.isBlank()) {
                        saved.add(materialChunkRepository.save(CourseMaterialChunk.builder()
                                .courseId(courseId)
                                .sourceType(sourceType)
                                .sourceId(sourceId)
                                .sourceTitle(sourceTitle != null ? sourceTitle : "Material")
                                .fileHash(fileHash)
                                .linkedTopicIdsJson(linkedTopicIdsJson)
                                .chunkIndex(i)
                                .chunkText(txt)
                                .build()));
                    }
                }
            }
            return saved;
        } catch (Exception e) {
            log.debug("Material text extraction skipped for {} {}: {}", sourceType, sourceId, e.getMessage());
            return List.of();
        }
    }

    private GenieChatAiRequest.TopicContextItem toTopicContext(Topic t, int chapterNum) {
        List<String> subtopics = new ArrayList<>();
        List<String> keyPoints = new ArrayList<>();
        List<Map<String, String>> keyTerms = new ArrayList<>();
        String parentTitle = "Chapter " + chapterNum;
        if (t.getReviewDataJson() != null && !t.getReviewDataJson().isBlank()) {
            try {
                Map<String, Object> parsed = objectMapper.readValue(t.getReviewDataJson(), new TypeReference<>() {});
                if (parsed.get("categoryTitle") != null && !String.valueOf(parsed.get("categoryTitle")).isBlank()) {
                    parentTitle = String.valueOf(parsed.get("categoryTitle")).trim();
                }
                if (parsed.get("subtopics") instanceof List<?> subs) {
                    for (Object sub : subs) {
                        if (sub instanceof Map<?, ?> m && m.get("title") != null) {
                            String st = String.valueOf(m.get("title")).trim();
                            String sm = m.get("summary") != null ? String.valueOf(m.get("summary")).trim() : "";
                            if (!st.isBlank()) {
                                subtopics.add(sm.isBlank() ? st : (st + ": " + sm));
                            }
                        } else if (sub != null && !String.valueOf(sub).isBlank()) {
                            subtopics.add(String.valueOf(sub).trim());
                        }
                    }
                }
                if (parsed.get("keyPoints") instanceof List<?> kps) {
                    for (Object kp : kps) {
                        if (kp != null && !String.valueOf(kp).isBlank()) {
                            keyPoints.add(String.valueOf(kp).trim());
                        }
                    }
                }
                if (parsed.get("keyTerms") instanceof List<?> kts) {
                    for (Object kt : kts) {
                        if (kt instanceof Map<?, ?> m && m.get("term") != null) {
                            Map<String, String> entry = new LinkedHashMap<>();
                            entry.put("term", String.valueOf(m.get("term")).trim());
                            entry.put("definition", m.get("definition") != null ? String.valueOf(m.get("definition")).trim() : "");
                            keyTerms.add(entry);
                        }
                    }
                }
            } catch (Exception ignored) {}
        }
        return GenieChatAiRequest.TopicContextItem.builder()
                .id(String.valueOf(t.getId()))
                .chapterNumber(chapterNum)
                .title(t.getChapterTitle())
                .parentTitle(parentTitle)
                .subtopics(subtopics)
                .contentExcerpt(t.getContentExcerpt())
                .keyPoints(keyPoints)
                .keyTerms(keyTerms)
                .build();
    }

    private List<GenieCitationDto> groundCitations(
            List<GenieChatAiResponseData.CitationItem> raw,
            Map<Long, Integer> chapterNumberByTopicId) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        List<GenieCitationDto> out = new ArrayList<>();
        Set<Long> seen = new HashSet<>();
        for (GenieChatAiResponseData.CitationItem item : raw) {
            if (item == null || item.topicId() == null) continue;
            try {
                Long tid = Long.parseLong(item.topicId().trim());
                if (chapterNumberByTopicId.containsKey(tid) && seen.add(tid)) {
                    int chapNum = item.chapterNumber() > 0 ? item.chapterNumber() : chapterNumberByTopicId.get(tid);
                    String label = (item.label() != null && !item.label().isBlank())
                            ? item.label().trim()
                            : ("Chapter " + chapNum);
                    out.add(new GenieCitationDto(tid, chapNum, label));
                }
            } catch (NumberFormatException ignored) {}
        }
        return out;
    }

    private void saveUsageLog(
            Long courseId,
            Long userId,
            int promptTokens,
            int outputTokens,
            long latencyMs,
            boolean cacheHit,
            String errorCode) {
        BigDecimal cost = BigDecimal.ZERO;
        if (!cacheHit && errorCode == null) {
            BigDecimal inCost = costPer1kInputUsd
                    .multiply(BigDecimal.valueOf(promptTokens))
                    .divide(BigDecimal.valueOf(1000), 6, RoundingMode.HALF_UP);
            BigDecimal outCost = costPer1kOutputUsd
                    .multiply(BigDecimal.valueOf(outputTokens))
                    .divide(BigDecimal.valueOf(1000), 6, RoundingMode.HALF_UP);
            cost = inCost.add(outCost);
        }
        usageLogRepository.save(GenieUsageLog.builder()
                .courseId(courseId)
                .userId(userId != null ? userId : 0L)
                .usageDate(LocalDate.now(AMMAN_ZONE))
                .promptTokens(promptTokens)
                .outputTokens(outputTokens)
                .estimatedCostUsd(cost)
                .latencyMs(latencyMs)
                .cacheHit(cacheHit)
                .errorCode(errorCode)
                .build());
    }

    public List<GenieCitationDto> parseCitationsJson(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    private String writeCitationsJson(List<GenieCitationDto> citations) {
        if (citations == null || citations.isEmpty()) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(citations);
        } catch (Exception e) {
            return null;
        }
    }

    private List<String> parseTopicIdStrings(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            List<?> raw = objectMapper.readValue(json, List.class);
            List<String> out = new ArrayList<>();
            for (Object o : raw) {
                if (o != null) out.add(String.valueOf(o));
            }
            return out;
        } catch (Exception e) {
            return List.of();
        }
    }

    private String computeScopedContentHash(
            List<GenieChatAiRequest.TopicContextItem> topics,
            List<GenieChatAiRequest.MaterialChunkItem> chunks,
            Long focusTopicId) {
        StringBuilder sb = new StringBuilder();
        String focusStr = focusTopicId != null ? String.valueOf(focusTopicId) : null;
        for (GenieChatAiRequest.TopicContextItem t : topics) {
            if (focusStr == null || focusStr.equals(t.getId())) {
                sb.append(t.getId()).append('|').append(t.getTitle()).append('|')
                        .append(t.getParentTitle() != null ? t.getParentTitle() : "").append('|')
                        .append(t.getSubtopics() != null ? t.getSubtopics() : List.of()).append('|')
                        .append(t.getContentExcerpt() != null ? t.getContentExcerpt() : "").append('|')
                        .append(t.getKeyPoints() != null ? t.getKeyPoints() : List.of()).append('|')
                        .append(t.getKeyTerms() != null ? t.getKeyTerms() : List.of()).append('\n');
            }
        }
        for (GenieChatAiRequest.MaterialChunkItem c : chunks) {
            if (focusStr == null || c.getTopicIds() == null || c.getTopicIds().isEmpty()
                    || c.getTopicIds().contains(focusStr)) {
                sb.append(c.getSourceType()).append('|').append(c.getSourceTitle())
                        .append('|').append(c.getText()).append('\n');
            }
        }
        return sha256(sb.toString());
    }

    private String sha256(String input) {
        return sha256Bytes((input != null ? input : "").getBytes(StandardCharsets.UTF_8));
    }

    private String sha256Bytes(byte[] bytes) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(bytes != null ? bytes : new byte[0]);
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (Exception e) {
            return Integer.toHexString(Arrays.hashCode(bytes));
        }
    }

    private ChatMessageDto toBotDto(ChatMessage m) {
        Topic topic = m.getTopic();
        return new ChatMessageDto(
                m.getId(),
                m.getCourse().getId(),
                null,
                "Genie",
                "/genie-mascot.webp",
                false,
                m.getContent(),
                m.getParentId(),
                topic != null ? topic.getId() : null,
                topic != null ? topic.getChapterTitle() : null,
                ChatMessageType.BOT,
                false,
                m.isPinnedMessage(),
                0L,
                m.getCreatedAt(),
                m.getBotStatus(),
                parseCitationsJson(m.getCitationsJson()),
                m.getCachedFromAt(),
                m.getTriggerMessageId(),
                0L,
                0L,
                null
        );
    }

    private void broadcastEvent(Long courseId, ChatEventDto event) {
        try {
            messagingTemplate.convertAndSend("/topic/courses/" + courseId + "/chat", event);
        } catch (Exception e) {
            log.warn("Failed to broadcast Genie chat event for course {}: {}", courseId, e.getMessage());
        }
    }
}
