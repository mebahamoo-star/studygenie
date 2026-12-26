package com.studygenie.backend.service.settings;

import com.studygenie.backend.dto.settings.*;
import com.studygenie.backend.entity.Student;
import com.studygenie.backend.entity.UserAvailabilityBlock;
import com.studygenie.backend.entity.UserSettings;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.exception.ResourceNotFoundException;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.repository.UserAvailabilityBlockRepository;
import com.studygenie.backend.repository.UserSettingsRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.ZoneId;
import java.util.*;
import java.util.regex.Pattern;

@Service
@RequiredArgsConstructor
public class UserSettingsService {

    public static final int MAX_DAILY_AVAILABILITY_MINUTES = 480;
    public static final int MIN_BLOCK_MINUTES = 15;

    private static final List<String> ORDERED_DAYS = List.of(
            "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"
    );
    private static final Set<String> VALID_DAYS = Set.copyOf(ORDERED_DAYS);
    private static final Set<String> VALID_LANGUAGES = Set.of("en", "ar");
    private static final Set<String> VALID_TIME_FORMATS = Set.of("12h", "24h");
    private static final Set<String> VALID_FIRST_DAYS = Set.of("SUNDAY", "SATURDAY", "MONDAY");

    private static final Pattern START_TIME_PATTERN = Pattern.compile("^([01][0-9]|2[0-3]):[0-5][0-9]$");
    private static final Pattern END_TIME_PATTERN = Pattern.compile("^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$");

    private final StudentRepository studentRepository;
    private final UserSettingsRepository userSettingsRepository;
    private final UserAvailabilityBlockRepository availabilityBlockRepository;

    @Transactional(readOnly = true)
    public UserSettingsResponse getSettings(Long userId) {
        Student student = requireStudent(userId);
        Optional<UserSettings> maybeSettings = userSettingsRepository.findById(userId);
        List<UserAvailabilityBlock> blocks = availabilityBlockRepository
                .findByStudentIdOrderByDayOfWeekAscStartTimeAsc(userId);
        return toResponse(student, maybeSettings.orElse(null), blocks);
    }

    @Transactional
    public UserSettingsResponse updateSettings(Long userId, UpdateUserSettingsRequest request) {
        Student student = requireStudent(userId);
        if (request == null) {
            return getSettings(userId);
        }

        boolean studentChanged = false;
        if (request.privacy() != null && request.privacy().showOnLeaderboards() != null) {
            student.setShowInCommunityLists(request.privacy().showOnLeaderboards());
            studentChanged = true;
        }
        if (request.languageRegion() != null && request.languageRegion().timezone() != null) {
            String tz = validateTimezone(request.languageRegion().timezone());
            student.setTimezone(tz);
            studentChanged = true;
        }
        if (studentChanged) {
            studentRepository.save(student);
        }

        boolean hasUserSettingsPatch = request.pomodoro() != null
                || (request.languageRegion() != null && (
                        request.languageRegion().language() != null
                        || request.languageRegion().timeFormat() != null
                        || request.languageRegion().firstDayOfWeek() != null
                ));

        UserSettings settings = userSettingsRepository.findById(userId).orElse(null);
        if (hasUserSettingsPatch) {
            if (settings == null) {
                settings = UserSettings.builder()
                        .student(student)
                        .build();
            }
            applyPomodoroPatch(settings, request.pomodoro());
            applyLanguageRegionPatch(settings, request.languageRegion());
            settings = userSettingsRepository.save(settings);
        }

        List<UserAvailabilityBlock> blocks;
        if (request.availability() != null) {
            blocks = replaceAvailabilityInternal(student, request.availability());
        } else {
            blocks = availabilityBlockRepository.findByStudentIdOrderByDayOfWeekAscStartTimeAsc(userId);
        }

        return toResponse(student, settings, blocks);
    }

    @Transactional
    public List<AvailabilityBlockDto> replaceAvailability(Long userId, List<AvailabilityBlockDto> blocks) {
        Student student = requireStudent(userId);
        List<AvailabilityBlockDto> safeBlocks = blocks != null ? blocks : List.of();
        List<UserAvailabilityBlock> saved = replaceAvailabilityInternal(student, safeBlocks);
        return toBlockDtos(saved);
    }

    /**
     * Returns saved availability aggregated to Python weekday hours (0=Monday .. 6=Sunday),
     * or {@link Optional#empty()} when the student has not saved any availability blocks.
     */
    @Transactional(readOnly = true)
    public Optional<Map<Integer, Double>> getSavedWeekdayHours(Long userId) {
        if (userId == null) {
            return Optional.empty();
        }
        List<UserAvailabilityBlock> blocks = availabilityBlockRepository
                .findByStudentIdOrderByDayOfWeekAscStartTimeAsc(userId);
        if (blocks.isEmpty()) {
            return Optional.empty();
        }
        Map<Integer, Integer> minutesByWeekday = new LinkedHashMap<>();
        for (int i = 0; i < 7; i++) {
            minutesByWeekday.put(i, 0);
        }
        for (UserAvailabilityBlock block : blocks) {
            int pyWeekday = toPythonWeekday(block.getDayOfWeek());
            if (pyWeekday < 0) continue;
            int duration = parseMinutes(block.getEndTime()) - parseMinutes(block.getStartTime());
            if (duration > 0) {
                minutesByWeekday.merge(pyWeekday, duration, Integer::sum);
            }
        }
        Map<Integer, Double> hoursByWeekday = new LinkedHashMap<>();
        for (Map.Entry<Integer, Integer> entry : minutesByWeekday.entrySet()) {
            int mins = Math.min(entry.getValue(), MAX_DAILY_AVAILABILITY_MINUTES);
            double hrs = mins == 0 ? 0.0 : Math.round((mins / 60.0) * 100.0) / 100.0;
            hoursByWeekday.put(entry.getKey(), hrs);
        }
        return Optional.of(hoursByWeekday);
    }

    /**
     * Computes average daily study hours across active (non-zero) days in a weekday-hours map.
     */
    public static double computeAverageDailyHours(Map<Integer, Double> weekdayHours) {
        if (weekdayHours == null || weekdayHours.isEmpty()) {
            return 2.0;
        }
        double sum = 0.0;
        int activeDays = 0;
        for (Double hrs : weekdayHours.values()) {
            if (hrs != null && hrs > 0.0) {
                sum += hrs;
                activeDays++;
            }
        }
        if (activeDays == 0) {
            return 2.0;
        }
        double avg = Math.round((sum / activeDays) * 100.0) / 100.0;
        return Math.max(0.25, Math.min(8.0, avg));
    }

    private List<UserAvailabilityBlock> replaceAvailabilityInternal(
            Student student,
            List<AvailabilityBlockDto> incoming
    ) {
        List<ValidatedBlock> validated = validateAvailability(incoming);
        availabilityBlockRepository.deleteByStudentId(student.getId());
        availabilityBlockRepository.flush();
        if (validated.isEmpty()) {
            return List.of();
        }
        List<UserAvailabilityBlock> entities = validated.stream()
                .map(b -> UserAvailabilityBlock.builder()
                        .student(student)
                        .dayOfWeek(b.dayOfWeek())
                        .startTime(b.startTime())
                        .endTime(b.endTime())
                        .build())
                .toList();
        return availabilityBlockRepository.saveAll(entities);
    }

    private List<ValidatedBlock> validateAvailability(List<AvailabilityBlockDto> incoming) {
        if (incoming == null || incoming.isEmpty()) {
            return List.of();
        }
        Map<String, List<ValidatedBlock>> byDay = new LinkedHashMap<>();
        Set<String> seenExact = new HashSet<>();

        for (AvailabilityBlockDto raw : incoming) {
            if (raw == null || raw.dayOfWeek() == null || raw.startTime() == null || raw.endTime() == null) {
                throw new BadRequestException("Availability blocks require dayOfWeek, startTime, and endTime.");
            }
            String day = raw.dayOfWeek().trim().toUpperCase(Locale.ROOT);
            if (!VALID_DAYS.contains(day)) {
                throw new BadRequestException("Invalid dayOfWeek: " + raw.dayOfWeek());
            }
            String start = raw.startTime().trim();
            String end = raw.endTime().trim();
            if (!START_TIME_PATTERN.matcher(start).matches()) {
                throw new BadRequestException("Invalid startTime format (expected HH:mm): " + raw.startTime());
            }
            if (!END_TIME_PATTERN.matcher(end).matches()) {
                throw new BadRequestException("Invalid endTime format (expected HH:mm or 24:00): " + raw.endTime());
            }
            int startMins = parseMinutes(start);
            int endMins = parseMinutes(end);
            if (startMins >= endMins) {
                throw new BadRequestException("Availability startTime must be before endTime (" + day + " " + start + "-" + end + ").");
            }
            if (endMins - startMins < MIN_BLOCK_MINUTES) {
                throw new BadRequestException("Availability blocks must be at least " + MIN_BLOCK_MINUTES + " minutes long.");
            }
            String exactKey = day + "|" + start + "|" + end;
            if (!seenExact.add(exactKey)) {
                continue;
            }
            byDay.computeIfAbsent(day, k -> new ArrayList<>())
                    .add(new ValidatedBlock(day, start, end, startMins, endMins));
        }

        List<ValidatedBlock> result = new ArrayList<>();
        for (String day : ORDERED_DAYS) {
            List<ValidatedBlock> dayBlocks = byDay.get(day);
            if (dayBlocks == null || dayBlocks.isEmpty()) {
                continue;
            }
            dayBlocks.sort(Comparator.comparingInt(ValidatedBlock::startMinutes)
                    .thenComparingInt(ValidatedBlock::endMinutes));
            int totalMinutes = 0;
            int prevEnd = -1;
            for (ValidatedBlock block : dayBlocks) {
                if (prevEnd > block.startMinutes()) {
                    throw new BadRequestException("Overlapping availability blocks on " + day + ".");
                }
                prevEnd = block.endMinutes();
                totalMinutes += (block.endMinutes() - block.startMinutes());
            }
            if (totalMinutes > MAX_DAILY_AVAILABILITY_MINUTES) {
                throw new BadRequestException("Availability for " + day + " cannot exceed 8 hours per day.");
            }
            result.addAll(dayBlocks);
        }
        return result;
    }

    private void applyPomodoroPatch(UserSettings settings, PomodoroSettingsDto patch) {
        if (patch == null) {
            return;
        }
        if (patch.focusMinutes() != null) {
            validateRange("pomodoro.focusMinutes", patch.focusMinutes(), 1, 120);
            settings.setPomodoroFocusMinutes(patch.focusMinutes());
        }
        if (patch.shortBreakMinutes() != null) {
            validateRange("pomodoro.shortBreakMinutes", patch.shortBreakMinutes(), 1, 30);
            settings.setPomodoroShortBreakMinutes(patch.shortBreakMinutes());
        }
        if (patch.longBreakMinutes() != null) {
            validateRange("pomodoro.longBreakMinutes", patch.longBreakMinutes(), 5, 60);
            settings.setPomodoroLongBreakMinutes(patch.longBreakMinutes());
        }
        if (patch.sessionsBeforeLongBreak() != null) {
            validateRange("pomodoro.sessionsBeforeLongBreak", patch.sessionsBeforeLongBreak(), 2, 8);
            settings.setPomodoroSessionsBeforeLong(patch.sessionsBeforeLongBreak());
        }
        if (patch.autoStartBreaks() != null) {
            settings.setPomodoroAutoStartBreaks(patch.autoStartBreaks());
        }
        if (patch.autoStartNextFocus() != null) {
            settings.setPomodoroAutoStartNextFocus(patch.autoStartNextFocus());
        }
        if (patch.soundEnabled() != null) {
            settings.setPomodoroSoundEnabled(patch.soundEnabled());
        }
        if (patch.soundVolume() != null) {
            validateRange("pomodoro.soundVolume", patch.soundVolume(), 0, 100);
            settings.setPomodoroSoundVolume(patch.soundVolume());
        }
    }

    private void applyLanguageRegionPatch(UserSettings settings, LanguageRegionSettingsDto patch) {
        if (patch == null) {
            return;
        }
        if (patch.language() != null) {
            String lang = patch.language().trim().toLowerCase(Locale.ROOT);
            if (!VALID_LANGUAGES.contains(lang)) {
                throw new BadRequestException("Invalid language. Supported values: en, ar.");
            }
            settings.setLanguage(lang);
        }
        if (patch.timeFormat() != null) {
            String fmt = patch.timeFormat().trim().toLowerCase(Locale.ROOT);
            if (!VALID_TIME_FORMATS.contains(fmt)) {
                throw new BadRequestException("Invalid timeFormat. Supported values: 12h, 24h.");
            }
            settings.setTimeFormat(fmt);
        }
        if (patch.firstDayOfWeek() != null) {
            String firstDay = patch.firstDayOfWeek().trim().toUpperCase(Locale.ROOT);
            if (!VALID_FIRST_DAYS.contains(firstDay)) {
                throw new BadRequestException("Invalid firstDayOfWeek. Supported values: SUNDAY, SATURDAY, MONDAY.");
            }
            settings.setFirstDayOfWeek(firstDay);
        }
    }

    private void validateRange(String field, int value, int min, int max) {
        if (value < min || value > max) {
            throw new BadRequestException(field + " must be between " + min + " and " + max + ".");
        }
    }

    private String validateTimezone(String rawTimezone) {
        String trimmed = rawTimezone.trim();
        if (trimmed.isEmpty()) {
            throw new BadRequestException("Timezone cannot be blank.");
        }
        try {
            return ZoneId.of(trimmed).getId();
        } catch (Exception e) {
            throw new BadRequestException("Invalid timezone: " + rawTimezone);
        }
    }

    private Student requireStudent(Long userId) {
        return studentRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found"));
    }

    private UserSettingsResponse toResponse(
            Student student,
            UserSettings settings,
            List<UserAvailabilityBlock> blocks
    ) {
        boolean hasSavedSettings = settings != null;
        boolean hasSavedAvailability = blocks != null && !blocks.isEmpty();

        ProfileSummaryDto profile = new ProfileSummaryDto(
                student.getFullName(),
                student.getEmail(),
                student.getAvatarUrl(),
                student.getUniversity() != null ? student.getUniversity().getId() : null,
                student.getUniversity() != null ? student.getUniversity().getName() : null,
                student.getEffectiveCollegeId(),
                student.getEffectiveCollegeName(),
                student.getDepartment()
        );

        PomodoroSettingsDto pomodoro = settings != null
                ? new PomodoroSettingsDto(
                        settings.getPomodoroFocusMinutes(),
                        settings.getPomodoroShortBreakMinutes(),
                        settings.getPomodoroLongBreakMinutes(),
                        settings.getPomodoroSessionsBeforeLong(),
                        settings.getPomodoroAutoStartBreaks(),
                        settings.getPomodoroAutoStartNextFocus(),
                        settings.getPomodoroSoundEnabled(),
                        settings.getPomodoroSoundVolume()
                )
                : new PomodoroSettingsDto(25, 5, 15, 4, false, false, true, 70);

        PrivacySettingsDto privacy = new PrivacySettingsDto(student.isShowInCommunityLists());

        LanguageRegionSettingsDto languageRegion = new LanguageRegionSettingsDto(
                settings != null ? settings.getLanguage() : "en",
                student.getTimezone() != null && !student.getTimezone().isBlank()
                        ? student.getTimezone()
                        : "Asia/Amman",
                settings != null ? settings.getTimeFormat() : "12h",
                settings != null ? settings.getFirstDayOfWeek() : "SUNDAY"
        );

        return new UserSettingsResponse(
                hasSavedSettings,
                hasSavedAvailability,
                profile,
                pomodoro,
                toBlockDtos(blocks),
                privacy,
                languageRegion
        );
    }

    private List<AvailabilityBlockDto> toBlockDtos(List<UserAvailabilityBlock> blocks) {
        if (blocks == null || blocks.isEmpty()) {
            return List.of();
        }
        return blocks.stream()
                .sorted(Comparator.comparingInt((UserAvailabilityBlock b) -> {
                    int idx = ORDERED_DAYS.indexOf(b.getDayOfWeek());
                    return idx >= 0 ? idx : 99;
                }).thenComparing(UserAvailabilityBlock::getStartTime))
                .map(b -> new AvailabilityBlockDto(b.getDayOfWeek(), b.getStartTime(), b.getEndTime()))
                .toList();
    }

    private static int toPythonWeekday(String dayOfWeek) {
        if (dayOfWeek == null) return -1;
        return ORDERED_DAYS.indexOf(dayOfWeek.trim().toUpperCase(Locale.ROOT));
    }

    private static int parseMinutes(String hhmm) {
        if ("24:00".equals(hhmm)) {
            return 24 * 60;
        }
        String[] parts = hhmm.split(":");
        return Integer.parseInt(parts[0]) * 60 + Integer.parseInt(parts[1]);
    }

    private record ValidatedBlock(
            String dayOfWeek,
            String startTime,
            String endTime,
            int startMinutes,
            int endMinutes
    ) {}
}
