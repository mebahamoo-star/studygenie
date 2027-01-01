package com.studygenie.backend.service.gamification.badge;

import com.studygenie.backend.dto.gamification.Badge;
import com.studygenie.backend.dto.gamification.GamificationProfile;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.List;
import java.util.Optional;

@Component
public class ProgressiveBadgeRule implements BadgeRule {

    @Override
    public Optional<Badge> evaluate(GamificationProfile profile, Clock clock) {
        List<Badge> all = evaluateAll(profile, clock);
        return all.isEmpty() ? Optional.empty() : Optional.of(all.get(0));
    }

    @Override
    public List<Badge> evaluateAll(GamificationProfile profile, Clock clock) {
        return ProgressiveBadgeCatalog.evaluateUnlocked(profile, clock);
    }
}
