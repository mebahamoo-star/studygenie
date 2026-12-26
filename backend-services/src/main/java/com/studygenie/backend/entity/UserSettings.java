package com.studygenie.backend.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.Instant;

/**
 * Per-student persisted preferences with active consumers.
 * Reuses existing columns on {@link Student} for profile, timezone, and privacy.
 * Note: {@code browserNotifications} is intentionally local per-device and not stored here.
 */
@Entity
@Table(name = "user_settings")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class UserSettings {

    @Id
    @Column(name = "student_id")
    private Long studentId;

    @OneToOne(fetch = FetchType.LAZY)
    @MapsId
    @JoinColumn(name = "student_id")
    private Student student;

    @Column(name = "pomodoro_focus_minutes", nullable = false)
    @Builder.Default
    private Integer pomodoroFocusMinutes = 25;

    @Column(name = "pomodoro_short_break_minutes", nullable = false)
    @Builder.Default
    private Integer pomodoroShortBreakMinutes = 5;

    @Column(name = "pomodoro_long_break_minutes", nullable = false)
    @Builder.Default
    private Integer pomodoroLongBreakMinutes = 15;

    @Column(name = "pomodoro_sessions_before_long", nullable = false)
    @Builder.Default
    private Integer pomodoroSessionsBeforeLong = 4;

    @Column(name = "pomodoro_auto_start_breaks", nullable = false)
    @Builder.Default
    private Boolean pomodoroAutoStartBreaks = false;

    @Column(name = "pomodoro_auto_start_next_focus", nullable = false)
    @Builder.Default
    private Boolean pomodoroAutoStartNextFocus = false;

    @Column(name = "pomodoro_sound_enabled", nullable = false)
    @Builder.Default
    private Boolean pomodoroSoundEnabled = true;

    @Column(name = "pomodoro_sound_volume", nullable = false)
    @Builder.Default
    private Integer pomodoroSoundVolume = 70;

    @Column(name = "language", nullable = false, length = 8)
    @Builder.Default
    private String language = "en";

    @Column(name = "time_format", nullable = false, length = 8)
    @Builder.Default
    private String timeFormat = "12h";

    @Column(name = "first_day_of_week", nullable = false, length = 16)
    @Builder.Default
    private String firstDayOfWeek = "SUNDAY";

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
}
