package com.studygenie.backend.adapter.jpa;

import com.studygenie.backend.dto.gamification.Badge;
import com.studygenie.backend.dto.gamification.GamificationProfile;
import com.studygenie.backend.dto.gamification.LeaderboardEntry;
import com.studygenie.backend.entity.GamificationEventLog;
import com.studygenie.backend.entity.PointsLedger;
import com.studygenie.backend.entity.Student;
import com.studygenie.backend.entity.StudentBadge;
import com.studygenie.backend.entity.StudyDay;
import com.studygenie.backend.entity.enums.PointsReason;
import com.studygenie.backend.enums.ActionType;
import com.studygenie.backend.repository.GamificationEventLogRepository;
import com.studygenie.backend.repository.PointsLedgerRepository;
import com.studygenie.backend.repository.StudentBadgeRepository;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.repository.StudyDayRepository;
import com.studygenie.backend.service.gamification.ActivityService;
import com.studygenie.backend.service.gamification.LevelCalculator;
import com.studygenie.backend.service.port.GamificationStore;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.UnaryOperator;
import java.util.stream.Collectors;

@Service
public class JpaGamificationStore implements GamificationStore {

    private final StudentRepository studentRepository;
    private final PointsLedgerRepository pointsLedgerRepository;
    private final GamificationEventLogRepository eventLogRepository;
    private final StudentBadgeRepository studentBadgeRepository;
    private final StudyDayRepository studyDayRepository;
    private final LevelCalculator levelCalculator;
    private final Clock clock;
    private final EntityManager entityManager;

    @org.springframework.beans.factory.annotation.Autowired
    public JpaGamificationStore(StudentRepository studentRepository, 
                                PointsLedgerRepository pointsLedgerRepository, 
                                GamificationEventLogRepository eventLogRepository,
                                StudentBadgeRepository studentBadgeRepository,
                                StudyDayRepository studyDayRepository,
                                LevelCalculator levelCalculator, 
                                Clock clock,
                                EntityManager entityManager) {
        this.studentRepository = studentRepository;
        this.pointsLedgerRepository = pointsLedgerRepository;
        this.eventLogRepository = eventLogRepository;
        this.studentBadgeRepository = studentBadgeRepository;
        this.studyDayRepository = studyDayRepository;
        this.levelCalculator = levelCalculator;
        this.clock = clock;
        this.entityManager = entityManager;
    }

    public JpaGamificationStore(StudentRepository studentRepository, 
                                PointsLedgerRepository pointsLedgerRepository, 
                                GamificationEventLogRepository eventLogRepository,
                                StudentBadgeRepository studentBadgeRepository,
                                LevelCalculator levelCalculator, 
                                Clock clock,
                                EntityManager entityManager) {
        this(studentRepository, pointsLedgerRepository, eventLogRepository, studentBadgeRepository,
                null, levelCalculator, clock, entityManager);
    }

    @Override
    @Transactional
    public GamificationProfile update(Long userId, UnaryOperator<GamificationProfile> function) {
        Student student = entityManager.find(Student.class, userId, LockModeType.PESSIMISTIC_WRITE);
        if (student == null) {
            throw new com.studygenie.backend.exception.ResourceNotFoundException("Student not found: " + userId);
        }

        String eventId = ActivityService.currentEventId.get();
        if (eventId != null && eventLogRepository.existsByStudentIdAndEventId(userId, eventId)) {
            return buildProfile(student);
        }

        GamificationProfile current = buildProfile(student);
        GamificationProfile updated = function.apply(current);

        if (updated == current) {
            return current;
        }

        int pointsAdded = updated.currentXp() - current.currentXp();
        if (pointsAdded != 0) {
            PointsReason reason = deduceReason(current, updated);
            PointsLedger ledger = PointsLedger.create(student, pointsAdded, reason, clock);
            pointsLedgerRepository.save(ledger);
        }

        if (eventId != null) {
            ActionType currentAction = ActivityService.currentActionType.get();
            if (currentAction == null) {
                for (Map.Entry<ActionType, Integer> entry : updated.dailyXp().entrySet()) {
                    int oldVal = current.dailyXp().getOrDefault(entry.getKey(), 0);
                    if (entry.getValue() > oldVal) {
                        currentAction = entry.getKey();
                        break;
                    }
                }
            }

            GamificationEventLog logEvent = new GamificationEventLog();
            logEvent.setStudent(student);
            logEvent.setEventId(eventId);
            logEvent.setActionType(currentAction);
            logEvent.setPointsAwarded(pointsAdded);
            eventLogRepository.save(logEvent);
        }

        student.setGeniePoints(updated.currentXp());
        student.setStreakCount(updated.currentStreakDays());
        student.setLongestStreakDays(updated.longestStreakDays());
        student.setLastStudyDate(updated.lastActiveDate());
        studentRepository.save(student);

        Set<String> oldBadges = current.unlockedBadges().stream().map(Badge::id).collect(Collectors.toSet());
        for (Badge b : updated.unlockedBadges()) {
            if (!oldBadges.contains(b.id())) {
                StudentBadge newBadge = new StudentBadge();
                newBadge.setStudent(student);
                newBadge.setBadgeId(b.id());
                newBadge.setName(b.name());
                newBadge.setDescription(b.description());
                newBadge.setUnlockedAt(b.unlockedAt());
                studentBadgeRepository.save(newBadge);
            }
        }

        return updated;
    }

    private PointsReason deduceReason(GamificationProfile oldProfile, GamificationProfile newProfile) {
        ActionType threadAction = ActivityService.currentActionType.get();
        if (threadAction != null) {
            return mapActionToReason(threadAction);
        }
        for (Map.Entry<ActionType, Integer> entry : newProfile.dailyXp().entrySet()) {
            int oldVal = oldProfile.dailyXp().getOrDefault(entry.getKey(), 0);
            if (entry.getValue() > oldVal) {
                return mapActionToReason(entry.getKey());
            }
        }
        return PointsReason.POMODORO_COMPLETED;
    }

    private PointsReason mapActionToReason(ActionType action) {
        return switch (action) {
            case QUIZ_PASSED, QUIZ_ATTEMPTED -> PointsReason.TOPIC_QUIZ_PASSED;
            case FLASHCARDS_REVIEWED -> PointsReason.FLASHCARD_REVIEWED;
            case PLAN_TASK_COMPLETED -> PointsReason.PLAN_TASK_COMPLETED;
            case TOPIC_COMPLETED -> PointsReason.TOPIC_COMPLETED;
            case PRACTICE_LOGGED -> PointsReason.PRACTICE_LOGGED;
            case DAILY_LOGIN -> PointsReason.DAILY_LOGIN;
            default -> PointsReason.POMODORO_COMPLETED;
        };
    }

    @Override
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void recordStudyDate(Long userId, LocalDate studyDate) {
        if (studyDayRepository == null || userId == null || studyDate == null) return;
        if (!studyDayRepository.existsByStudentIdAndStudyDate(userId, studyDate)) {
            studentRepository.findById(userId).ifPresent(student -> {
                try {
                    studyDayRepository.saveAndFlush(StudyDay.builder()
                            .student(student)
                            .studyDate(studyDate)
                            .build());
                } catch (DataIntegrityViolationException ignored) {
                    // Concurrent insert for the same (student_id, study_date) is safe to ignore
                }
            });
        }
    }

    @Override
    @Transactional(readOnly = true)
    public List<LocalDate> getStudyDates(Long userId) {
        if (studyDayRepository == null || userId == null) return List.of();
        return studyDayRepository.findByStudentIdOrderByStudyDateAsc(userId).stream()
                .map(StudyDay::getStudyDate)
                .toList();
    }

    @Override
    @Transactional(readOnly = true)
    public GamificationProfile getProfile(Long userId) {
        Optional<Student> studentOpt = studentRepository.findById(userId);
        if (studentOpt.isEmpty()) {
            return GamificationProfile.empty(userId);
        }
        return buildProfile(studentOpt.get());
    }

    private GamificationProfile buildProfile(Student student) {
        java.time.ZoneId zone = ActivityService.currentUserZone.get();
        if (zone == null) {
            String tz = student.getTimezone();
            if (tz != null && !tz.isBlank()) {
                try {
                    zone = java.time.ZoneId.of(tz.trim());
                } catch (Exception ignored) {
                    zone = java.time.ZoneId.of("Asia/Amman");
                }
            } else {
                zone = java.time.ZoneId.of("Asia/Amman");
            }
        }
        LocalDate localToday = LocalDate.now(clock.withZone(zone));
        LocalDateTime startOfDay = localToday.atTime(0, 0).atZone(zone).withZoneSameInstant(java.time.ZoneOffset.UTC).toLocalDateTime();
        List<GamificationEventLog> todayEvents = eventLogRepository.findByStudentIdAndCreatedAtAfter(student.getId(), startOfDay);
        
        Map<ActionType, Integer> dailyXp = new EnumMap<>(ActionType.class);
        for (GamificationEventLog e : todayEvents) {
            if (e.getActionType() != null) {
                dailyXp.merge(e.getActionType(), e.getPointsAwarded(), Integer::sum);
            }
        }
        
        List<Badge> badges = studentBadgeRepository.findByStudentId(student.getId()).stream()
                .map(sb -> new Badge(sb.getBadgeId(), sb.getName(), sb.getDescription(), sb.getUnlockedAt()))
                .collect(Collectors.toList());

        Map<ActionType, Integer> actionCounts = new EnumMap<>(ActionType.class);
        for (Object[] row : eventLogRepository.countActionsByStudentId(student.getId())) {
            if (row != null && row.length >= 2 && row[0] instanceof ActionType at && row[1] instanceof Number num) {
                actionCounts.put(at, num.intValue());
            }
        }
                
        int level = levelCalculator.calculateLevel(student.getGeniePoints());
        
        return new GamificationProfile(
                student.getId(),
                student.getFullName(),
                student.getGeniePoints(),
                level,
                student.getStreakCount(),
                student.getLongestStreakDays(),
                student.getLastStudyDate(),
                badges,
                dailyXp,
                Set.of(), // In-memory processedEventIds no longer used
                false,
                false,
                actionCounts,
                List.of(),
                student.getStreakCount() > 0 ? com.studygenie.backend.enums.StreakState.NORMAL : com.studygenie.backend.enums.StreakState.NONE,
                null
        );
    }

    @Override
    @Transactional(readOnly = true)
    public List<LeaderboardEntry> getTop10() {
        return studentRepository.findAll().stream()
                .sorted(Comparator.comparing(Student::getGeniePoints).reversed()
                        .thenComparing(Student::getFullName)
                        .thenComparing(Student::getId))
                .limit(10)
                .map(s -> new LeaderboardEntry(
                        s.getId(),
                        s.getFullName(),
                        s.getGeniePoints(),
                        levelCalculator.calculateLevel(s.getGeniePoints()),
                        s.getAvatarUrl(),
                        s.getUniversity() != null ? s.getUniversity().getName() : null,
                        s.getCollege()
                ))
                .collect(Collectors.toList());
    }

    @Override
    @Transactional(readOnly = true)
    public int getLeaderboardRank(Long userId) {
        if (userId == null) {
            return 0;
        }
        List<Student> ranked = studentRepository.findAll().stream()
                .sorted(Comparator.comparing(Student::getGeniePoints).reversed()
                        .thenComparing(Student::getFullName)
                        .thenComparing(Student::getId))
                .toList();
        for (int i = 0; i < ranked.size(); i++) {
            if (userId.equals(ranked.get(i).getId())) {
                return i + 1;
            }
        }
        return 0;
    }
}
