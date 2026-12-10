package com.studygenie.backend.service.gamification;

import com.studygenie.backend.config.GamificationProperties;
import com.studygenie.backend.dto.gamification.Badge;
import com.studygenie.backend.dto.gamification.GamificationProfile;
import com.studygenie.backend.enums.ActionType;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.service.gamification.badge.BadgeRule;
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
            GamificationProfile updated = store.update(userId, currentProfile -> {
                if (currentProfile.processedEventIds().contains(effectiveEventId)) {
                    log.debug("Event {} already processed for user {}", effectiveEventId, userId);
                    return currentProfile;
                }

                boolean isNewDay = currentProfile.lastActiveDate() == null
                        || !currentProfile.lastActiveDate().isEqual(today);
                Map<ActionType, Integer> baseDailyXp = isNewDay ? Map.of() : currentProfile.dailyXp();

                store.recordStudyDate(userId, today);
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
                        snap.streakState(),
                        snap.expiresAt()
                );

                return evaluateBadges(next);
            });
            return applyEffectiveSnapshot(userId, updated, now, userZone, maxGapDays, hourglassHours);
        } finally {
            currentEventId.remove();
            currentActionType.remove();
            currentUserZone.remove();
        }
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
            return applyEffectiveSnapshot(userId, raw, now, userZone, maxGapDays, hourglassHours);
        } finally {
            currentUserZone.remove();
        }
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
            Optional<Badge> optBadge = rule.evaluate(profile, clock);
            if (optBadge.isPresent() && !existingBadgeIds.contains(optBadge.get().id())) {
                newBadges.add(optBadge.get());
                changed = true;
            }
        }

        if (!changed) return profile;

        return new GamificationProfile(
                profile.userId(), profile.displayName(), profile.currentXp(), profile.currentLevel(),
                profile.currentStreakDays(), profile.longestStreakDays(), profile.lastActiveDate(),
                newBadges, profile.dailyXp(), profile.processedEventIds(),
                profile.studiedToday(), profile.streakAtRisk(),
                profile.streakState(), profile.expiresAt()
        );
    }
}
