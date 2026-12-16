package com.studygenie.backend.service.gamification;

import com.studygenie.backend.config.GamificationProperties;
import com.studygenie.backend.dto.gamification.Badge;
import com.studygenie.backend.dto.gamification.BadgeCategoryProgress;
import com.studygenie.backend.dto.gamification.GamificationProfile;
import com.studygenie.backend.enums.ActionType;
import com.studygenie.backend.enums.ReviewRating;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.service.gamification.badge.BadgeRule;
import com.studygenie.backend.service.gamification.badge.ProgressiveBadgeCatalog;
import com.studygenie.backend.service.port.GamificationStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;

@Service
public class ActivityService {

    private static final Logger log = LoggerFactory.getLogger(ActivityService.class);

    public static final ThreadLocal<String> currentEventId = new ThreadLocal<>();
    public static final ThreadLocal<ActionType> currentActionType = new ThreadLocal<>();
    public static final ThreadLocal<ZoneId> currentUserZone = new ThreadLocal<>();

    private final GamificationStore store;
    private final GamificationProperties properties;
    private final LevelCalculator levelCalculator;
    private final List<BadgeRule> badgeRules;
    private final Clock clock;
    private final StudentRepository studentRepository;

    @Autowired
    public ActivityService(
            GamificationStore store,
            GamificationProperties properties,
            LevelCalculator levelCalculator,
            List<BadgeRule> badgeRules,
            Clock clock,
            @Autowired(required = false) StudentRepository studentRepository) {
        this.store = store;
        this.properties = properties;
        this.levelCalculator = levelCalculator;
        this.badgeRules = badgeRules != null ? badgeRules : List.of();
        this.clock = clock;
        this.studentRepository = studentRepository;
    }

    public ActivityService(
            GamificationStore store,
            GamificationProperties properties,
            LevelCalculator levelCalculator,
            List<BadgeRule> badgeRules,
            Clock clock) {
        this(store, properties, levelCalculator, badgeRules, clock, null);
    }

    public static final int DEFAULT_FLASHCARD_DAILY_XP_LIMIT = 300;

    public record FlashcardXpAwardResult(
            int xpEarned,
            int dailyFlashcardXp,
            int dailyFlashcardXpLimit,
            boolean dailyLimitReached,
            GamificationProfile profile,
            List<Badge> newlyUnlockedBadges
    ) {}

    @Transactional
    public GamificationProfile recordActivity(Long userId, ActionType actionType) {
        return recordActivity(userId, actionType, userId + ":" + actionType.name() + ":" + UUID.randomUUID(), 1, null);
    }

    @Transactional
    public GamificationProfile recordActivity(
            Long userId,
            ActionType actionType,
            String eventId,
            int baseMultiplier,
            String displayNameOverride) {
        String effectiveEventId = (eventId != null && !eventId.isBlank())
                ? eventId
                : userId + ":" + actionType.name() + ":" + UUID.randomUUID();

        ZoneId userZone = resolveUserZone(userId);
        java.time.Instant now = clock.instant();
        LocalDate today = LocalDate.now(clock.withZone(userZone));
        int maxGapDays = properties.getStreakMaxGapDays();
        int hourglassHours = properties.getStreakHourglassWindowHours();

        currentEventId.set(effectiveEventId);
        currentActionType.set(actionType);
        currentUserZone.set(userZone);
        try {
            // Persist study day in its own REQUIRES_NEW transaction before XP/ledger/event-log updates
            store.recordStudyDate(userId, today);
            GamificationProfile updated = store.update(userId, currentProfile -> {
                if (currentProfile.processedEventIds().contains(effectiveEventId)) {
                    log.debug("Event {} already processed for user {}", effectiveEventId, userId);
                    return currentProfile;
                }

                boolean isNewDay = currentProfile.lastActiveDate() == null
                        || !currentProfile.lastActiveDate().isEqual(today);
                Map<ActionType, Integer> baseDailyXp = isNewDay ? Map.of() : currentProfile.dailyXp();

                List<LocalDate> studyDates = new ArrayList<>(store.getStudyDates(userId));
                if (studyDates.isEmpty() && currentProfile.lastActiveDate() != null) {
                    studyDates.add(currentProfile.lastActiveDate());
                }
                if (!studyDates.contains(today)) {
                    studyDates.add(today);
                }

                StreakCalculator.StreakSnapshot snap = StreakCalculator.evaluate(
                        studyDates, now, userZone, maxGapDays, hourglassHours
                );
                int longest = Math.max(currentProfile.longestStreakDays(), snap.longestStreakDays());

                String displayName = currentProfile.displayName();
                if (displayName != null && displayName.startsWith("User ") && displayNameOverride != null) {
                    displayName = displayNameOverride;
                }

                int xpToAdd = calculateXp(actionType, Math.max(0, baseMultiplier), baseDailyXp);
                int newXp = currentProfile.currentXp() + xpToAdd;
                int newLevel = levelCalculator.calculateLevel(newXp);

                Map<ActionType, Integer> newDailyXp = new EnumMap<>(ActionType.class);
                newDailyXp.putAll(baseDailyXp);
                newDailyXp.merge(actionType, xpToAdd, Integer::sum);

                Set<String> newProcessed = new HashSet<>(currentProfile.processedEventIds());
                newProcessed.add(effectiveEventId);

                Map<ActionType, Integer> newActionCounts = new EnumMap<>(ActionType.class);
                newActionCounts.putAll(currentProfile.actionCounts());
                newActionCounts.merge(actionType, 1, Integer::sum);

                GamificationProfile next = new GamificationProfile(
                        currentProfile.userId(),
                        displayName,
                        newXp,
                        newLevel,
                        snap.currentStreakDays(),
                        longest,
                        snap.lastStudyDate(),
                        currentProfile.unlockedBadges(),
                        newDailyXp,
                        newProcessed,
                        snap.studiedToday(),
                        snap.streakAtRisk(),
                        newActionCounts,
                        currentProfile.badgeProgress(),
                        snap.streakState(),
                        snap.expiresAt()
                );

                return evaluateBadges(next);
            });
            return enrichProfileWithProgress(
                    applyEffectiveSnapshot(userId, updated, now, userZone, maxGapDays, hourglassHours)
            );
        } finally {
            currentEventId.remove();
            currentActionType.remove();
            currentUserZone.remove();
        }
    }

    @Transactional
    public FlashcardXpAwardResult awardFlashcardReviewXp(Long userId, String cardId, ReviewRating rating) {
        ZoneId userZone = resolveUserZone(userId);
        LocalDate today = LocalDate.now(clock.withZone(userZone));
        int dailyLimit = getFlashcardDailyLimit();
        int baseXp = flashcardXpForRating(rating);

        if (rating == null || rating == ReviewRating.AGAIN || baseXp <= 0) {
            GamificationProfile current = enrichProfileWithProgress(getProfile(userId));
            int dailyXp = current.dailyXp().getOrDefault(ActionType.FLASHCARDS_REVIEWED, 0);
            return new FlashcardXpAwardResult(
                    0,
                    dailyXp,
                    dailyLimit,
                    dailyXp >= dailyLimit,
                    current,
                    List.of()
            );
        }

        String rawEventId = userId + ":FC:" + today + ":" + cardId;
        String effectiveEventId = rawEventId.length() <= 128
                ? rawEventId
                : (userId + ":FC:" + today + ":" + UUID.nameUUIDFromBytes(cardId.getBytes(java.nio.charset.StandardCharsets.UTF_8)));

        Set<String> beforeBadgeIds = new HashSet<>();
        int[] awardedXpHolder = new int[]{0};

        currentEventId.set(effectiveEventId);
        currentActionType.set(ActionType.FLASHCARDS_REVIEWED);
        currentUserZone.set(userZone);
        try {
            // Persist study day in its own REQUIRES_NEW transaction before XP/ledger/event-log updates
            store.recordStudyDate(userId, today);
            GamificationProfile before = store.getProfile(userId);
            for (Badge b : before.unlockedBadges()) {
                beforeBadgeIds.add(b.id());
            }

            GamificationProfile result = store.update(userId, currentProfile -> {
                if (currentProfile.processedEventIds().contains(effectiveEventId)) {
                    log.debug("Flashcard XP already awarded today for user {} card {}", userId, cardId);
                    return currentProfile;
                }

                boolean isNewDay = currentProfile.lastActiveDate() == null
                        || !currentProfile.lastActiveDate().isEqual(today);
                Map<ActionType, Integer> baseDailyXp = isNewDay ? Map.of() : currentProfile.dailyXp();

                List<LocalDate> studyDates = new ArrayList<>(store.getStudyDates(userId));
                if (studyDates.isEmpty() && currentProfile.lastActiveDate() != null) {
                    studyDates.add(currentProfile.lastActiveDate());
                }
                if (!studyDates.contains(today)) {
                    studyDates.add(today);
                }

                int maxGapDays = properties.getStreakMaxGapDays();
                int hourglassHours = properties.getStreakHourglassWindowHours();
                java.time.Instant now = clock.instant();
                StreakCalculator.StreakSnapshot snap = StreakCalculator.evaluate(
                        studyDates, now, userZone, maxGapDays, hourglassHours
                );
                int longest = Math.max(currentProfile.longestStreakDays(), snap.longestStreakDays());

                int currentToday = baseDailyXp.getOrDefault(ActionType.FLASHCARDS_REVIEWED, 0);
                int xpToAdd = Math.max(0, Math.min(baseXp, dailyLimit - currentToday));
                awardedXpHolder[0] = xpToAdd;

                int newXp = currentProfile.currentXp() + xpToAdd;
                int newLevel = levelCalculator.calculateLevel(newXp);

                Map<ActionType, Integer> newDailyXp = new EnumMap<>(ActionType.class);
                newDailyXp.putAll(baseDailyXp);
                newDailyXp.merge(ActionType.FLASHCARDS_REVIEWED, xpToAdd, Integer::sum);

                Set<String> newProcessed = new HashSet<>(currentProfile.processedEventIds());
                newProcessed.add(effectiveEventId);

                Map<ActionType, Integer> newActionCounts = new EnumMap<>(ActionType.class);
                newActionCounts.putAll(currentProfile.actionCounts());
                newActionCounts.merge(ActionType.FLASHCARDS_REVIEWED, 1, Integer::sum);

                GamificationProfile updatedProfile = new GamificationProfile(
                        currentProfile.userId(),
                        currentProfile.displayName(),
                        newXp,
                        newLevel,
                        snap.currentStreakDays(),
                        longest,
                        snap.lastStudyDate(),
                        currentProfile.unlockedBadges(),
                        newDailyXp,
                        newProcessed,
                        snap.studiedToday(),
                        snap.streakAtRisk(),
                        newActionCounts,
                        currentProfile.badgeProgress(),
                        snap.streakState(),
                        snap.expiresAt()
                );

                return evaluateBadges(updatedProfile);
            });

            GamificationProfile enriched = enrichProfileWithProgress(
                    applyEffectiveSnapshot(
                            userId,
                            result,
                            clock.instant(),
                            userZone,
                            properties.getStreakMaxGapDays(),
                            properties.getStreakHourglassWindowHours()
                    )
            );
            int dailyXp = enriched.dailyXp().getOrDefault(ActionType.FLASHCARDS_REVIEWED, 0);
            List<Badge> newlyUnlocked = enriched.unlockedBadges().stream()
                    .filter(b -> !beforeBadgeIds.contains(b.id()))
                    .toList();

            return new FlashcardXpAwardResult(
                    awardedXpHolder[0],
                    dailyXp,
                    dailyLimit,
                    dailyXp >= dailyLimit,
                    enriched,
                    newlyUnlocked
            );
        } finally {
            currentEventId.remove();
            currentActionType.remove();
            currentUserZone.remove();
        }
    }

    public static int flashcardXpForRating(ReviewRating rating) {
        if (rating == null) return 0;
        return switch (rating) {
            case EASY -> 25;
            case GOOD -> 15;
            case HARD -> 5;
            case AGAIN -> 0;
        };
    }

    public int getFlashcardDailyLimit() {
        if (properties != null && properties.getDailyCapPerAction() != null) {
            Integer configured = properties.getDailyCapPerAction().get(ActionType.FLASHCARDS_REVIEWED.name());
            if (configured != null && configured > 0) {
                return configured;
            }
        }
        return DEFAULT_FLASHCARD_DAILY_XP_LIMIT;
    }

    @Transactional(readOnly = true)
    public GamificationProfile getProfile(Long userId) {
        ZoneId userZone = resolveUserZone(userId);
        java.time.Instant now = clock.instant();
        int maxGapDays = properties.getStreakMaxGapDays();
        int hourglassHours = properties.getStreakHourglassWindowHours();
        currentUserZone.set(userZone);
        try {
            GamificationProfile raw = store.getProfile(userId);
            return enrichProfileWithProgress(
                    applyEffectiveSnapshot(userId, raw, now, userZone, maxGapDays, hourglassHours)
            );
        } finally {
            currentUserZone.remove();
        }
    }

    private GamificationProfile enrichProfileWithProgress(GamificationProfile profile) {
        List<Badge> mergedBadges = ProgressiveBadgeCatalog.mergeEarnedBadges(profile, clock);
        GamificationProfile withMerged = profile.withBadgesAndProgress(mergedBadges, List.of());
        List<BadgeCategoryProgress> progress = ProgressiveBadgeCatalog.buildProgress(withMerged);
        return withMerged.withBadgesAndProgress(mergedBadges, progress);
    }

    private GamificationProfile applyEffectiveSnapshot(
            Long userId,
            GamificationProfile raw,
            java.time.Instant now,
            ZoneId zone,
            int maxGapDays,
            int hourglassHours) {
        List<LocalDate> dates = new ArrayList<>(store.getStudyDates(userId));
        if (dates.isEmpty() && raw.lastActiveDate() != null) {
            dates.add(raw.lastActiveDate());
        }
        if (dates.isEmpty()) {
            return raw;
        }
        StreakCalculator.StreakSnapshot snap = StreakCalculator.evaluate(dates, now, zone, maxGapDays, hourglassHours);
        int longest = Math.max(raw.longestStreakDays(), snap.longestStreakDays());
        return new GamificationProfile(
                raw.userId(),
                raw.displayName(),
                raw.currentXp(),
                raw.currentLevel(),
                snap.currentStreakDays(),
                longest,
                snap.lastStudyDate(),
                raw.unlockedBadges(),
                raw.dailyXp(),
                raw.processedEventIds(),
                snap.studiedToday(),
                snap.streakAtRisk(),
                raw.actionCounts(),
                raw.badgeProgress(),
                snap.streakState(),
                snap.expiresAt()
        );
    }

    public ZoneId resolveUserZone(Long userId) {
        if (studentRepository != null && userId != null) {
            try {
                Optional<String> tzOpt = studentRepository.findById(userId)
                        .map(s -> s.getTimezone());
                if (tzOpt.isPresent() && tzOpt.get() != null && !tzOpt.get().isBlank()) {
                    return ZoneId.of(tzOpt.get().trim());
                }
            } catch (DateTimeException e) {
                log.warn("Invalid stored timezone for user {}, falling back to default", userId);
            }
        }
        return getDefaultZone();
    }

    public ZoneId getDefaultZone() {
        String configured = properties.getDefaultTimezone();
        if (configured != null && !configured.isBlank()) {
            try {
                return ZoneId.of(configured.trim());
            } catch (DateTimeException e) {
                log.warn("Invalid configured default timezone '{}', falling back to Asia/Amman", configured);
            }
        }
        return ZoneId.of("Asia/Amman");
    }

    public ZoneId validateTimezone(String rawTimezone) {
        if (rawTimezone == null || rawTimezone.isBlank()) {
            throw new BadRequestException("Timezone must not be blank");
        }
        try {
            return ZoneId.of(rawTimezone.trim());
        } catch (DateTimeException e) {
            throw new BadRequestException("Invalid timezone: " + rawTimezone);
        }
    }

    private int calculateXp(ActionType type, int multiplier, Map<ActionType, Integer> dailyXp) {
        if (multiplier <= 0 || properties.getXpPerAction() == null) return 0;
        Integer base = properties.getXpPerAction().get(type.name());
        if (base == null || base <= 0) return 0;

        int proposedXp = base * multiplier;
        Integer cap = properties.getDailyCapPerAction() != null
                ? properties.getDailyCapPerAction().get(type.name())
                : null;
        if (cap != null) {
            int currentToday = dailyXp.getOrDefault(type, 0);
            if (currentToday >= cap) return 0;
            if (currentToday + proposedXp > cap) {
                return cap - currentToday;
            }
        }
        return proposedXp;
    }

    private GamificationProfile evaluateBadges(GamificationProfile profile) {
        List<Badge> newBadges = new ArrayList<>(profile.unlockedBadges());
        Set<String> existingBadgeIds = new HashSet<>();
        for (Badge b : newBadges) {
            existingBadgeIds.add(b.id());
        }

        boolean changed = false;
        for (BadgeRule rule : badgeRules) {
            List<Badge> candidates = rule.evaluateAll(profile, clock);
            for (Badge candidate : candidates) {
                if (!existingBadgeIds.contains(candidate.id())) {
                    newBadges.add(candidate);
                    existingBadgeIds.add(candidate.id());
                    changed = true;
                }
            }
        }

        if (!changed) return profile;

        return new GamificationProfile(
                profile.userId(), profile.displayName(), profile.currentXp(), profile.currentLevel(),
                profile.currentStreakDays(), profile.longestStreakDays(), profile.lastActiveDate(),
                newBadges, profile.dailyXp(), profile.processedEventIds(),
                profile.studiedToday(), profile.streakAtRisk(),
                profile.actionCounts(), profile.badgeProgress(),
                profile.streakState(), profile.expiresAt()
        );
    }
}
