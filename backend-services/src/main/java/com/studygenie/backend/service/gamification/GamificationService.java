package com.studygenie.backend.service.gamification;

import com.studygenie.backend.config.GamificationProperties;
import com.studygenie.backend.dto.gamification.Badge;
import com.studygenie.backend.event.UserActionCompletedEvent;
import com.studygenie.backend.service.gamification.badge.BadgeRule;
import com.studygenie.backend.service.port.GamificationStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.util.*;

@Service
public class GamificationService {

    private static final Logger log = LoggerFactory.getLogger(GamificationService.class);

    private final GamificationStore store;
    private final GamificationProperties properties;
    private final LevelCalculator levelCalculator;
    private final List<BadgeRule> badgeRules;
    private final Clock clock;
    
    private final ActivityService activityService;

    public static final ThreadLocal<String> currentEventId = ActivityService.currentEventId;

    @org.springframework.beans.factory.annotation.Autowired
    public GamificationService(
            ActivityService activityService,
            GamificationStore store,
            GamificationProperties properties,
            LevelCalculator levelCalculator,
            List<BadgeRule> badgeRules,
            Clock clock) {
        this.activityService = activityService;
        this.store = store;
        this.properties = properties;
        this.levelCalculator = levelCalculator;
        this.badgeRules = badgeRules;
        this.clock = clock;
    }

    public GamificationService(
            GamificationStore store,
            GamificationProperties properties,
            LevelCalculator levelCalculator,
            List<BadgeRule> badgeRules,
            Clock clock) {
        this(new ActivityService(store, properties, levelCalculator, badgeRules, clock),
                store, properties, levelCalculator, badgeRules, clock);
    }

    @EventListener
    public void handleUserAction(UserActionCompletedEvent event) {
        try {
            activityService.recordActivity(
                    event.userId(),
                    event.actionType(),
                    event.eventId(),
                    event.baseMultiplier(),
                    event.displayName()
            );
        } catch (Exception e) {
            log.error("Failed to process gamification event for user {}: {}", event.userId(), e.getMessage(), e);
        }
    }
}
