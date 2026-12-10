package com.studygenie.backend.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import java.util.Map;

@ConfigurationProperties(prefix = "gamification")
public class GamificationProperties {
    
    private Map<String, Integer> xpPerAction;
    private Map<String, Integer> dailyCapPerAction;
    private int streakBadgeThresholdDays = 3; // Default threshold
    private String defaultTimezone = "Asia/Amman";
    private int streakMaxGapDays = 2;
    private int streakHourglassWindowHours = 4;

    @org.springframework.beans.factory.annotation.Value("${streak.max-gap-days:2}")
    public void setStreakMaxGapDays(int streakMaxGapDays) {
        this.streakMaxGapDays = Math.max(1, streakMaxGapDays);
    }

    public int getStreakMaxGapDays() {
        return streakMaxGapDays;
    }

    @org.springframework.beans.factory.annotation.Value("${streak.hourglass-window-hours:4}")
    public void setStreakHourglassWindowHours(int streakHourglassWindowHours) {
        this.streakHourglassWindowHours = Math.max(1, streakHourglassWindowHours);
    }

    public int getStreakHourglassWindowHours() {
        return streakHourglassWindowHours;
    }

    public Map<String, Integer> getXpPerAction() {
        return xpPerAction;
    }

    public void setXpPerAction(Map<String, Integer> xpPerAction) {
        this.xpPerAction = xpPerAction;
    }

    public Map<String, Integer> getDailyCapPerAction() {
        return dailyCapPerAction;
    }

    public void setDailyCapPerAction(Map<String, Integer> dailyCapPerAction) {
        this.dailyCapPerAction = dailyCapPerAction;
    }

    public int getStreakBadgeThresholdDays() {
        return streakBadgeThresholdDays;
    }

    public void setStreakBadgeThresholdDays(int streakBadgeThresholdDays) {
        this.streakBadgeThresholdDays = streakBadgeThresholdDays;
    }

    public String getDefaultTimezone() {
        return defaultTimezone;
    }

    public void setDefaultTimezone(String defaultTimezone) {
        this.defaultTimezone = defaultTimezone;
    }
}
