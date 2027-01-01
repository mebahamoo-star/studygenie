package com.studygenie.backend.adapter.jpa;

import com.studygenie.backend.entity.Student;
import com.studygenie.backend.entity.University;
import com.studygenie.backend.entity.enums.AccountStatus;
import com.studygenie.backend.entity.enums.Role;
import com.studygenie.backend.exception.DuplicateResourceException;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.repository.UniversityRepository;
import com.studygenie.backend.service.auth.UserAccount;
import com.studygenie.backend.service.auth.UserAccountStore;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
public class JpaUserAccountStore implements UserAccountStore {

    private final StudentRepository studentRepository;
    private final UniversityRepository universityRepository;

    public JpaUserAccountStore(StudentRepository studentRepository) {
        this(studentRepository, null);
    }

    @Autowired
    public JpaUserAccountStore(StudentRepository studentRepository, UniversityRepository universityRepository) {
        this.studentRepository = studentRepository;
        this.universityRepository = universityRepository;
    }

    private University resolveDefaultUniversity() {
        if (universityRepository == null) {
            return null;
        }
        List<University> all = universityRepository.findAll();
        if (all.isEmpty()) {
            return null;
        }
        return all.stream()
                .filter(u -> u.getName() != null && u.getName().toLowerCase().contains("utah"))
                .findFirst()
                .orElse(all.get(0));
    }

    private UserAccount mapToRecord(Student student) {
        University uni = student.getUniversity();
        com.studygenie.backend.entity.College col = student.getCollegeRef();
        return new UserAccount(
                student.getId(),
                student.getFullName(),
                student.getEmail(),
                student.getPassword(),
                student.getCreatedAt() != null ? student.getCreatedAt().toInstant(ZoneOffset.UTC) : null,
                student.getRole(),
                student.getStatus(),
                student.getAvatarUrl(),
                student.getAvatarPath(),
                student.getAvatarUpdatedAt() != null ? student.getAvatarUpdatedAt().toInstant(ZoneOffset.UTC) : null,
                student.isEmailVerified(),
                uni != null ? uni.getId() : null,
                uni != null ? uni.getName() : null,
                student.getFullNameUpdatedAt() != null ? student.getFullNameUpdatedAt().toInstant(ZoneOffset.UTC) : null,
                student.getTimezone(),
                student.getEffectiveCollegeName(),
                col != null ? col.getId() : null,
                student.getDepartment(),
                student.isShowInCommunityLists()
        );
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<UserAccount> findByEmail(String normalizedEmail) {
        return studentRepository.findByEmailWithAffiliation(normalizedEmail).map(this::mapToRecord);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<UserAccount> findById(Long id) {
        return studentRepository.findByIdWithAffiliation(id).map(this::mapToRecord);
    }

    @Override
    public boolean existsByEmail(String normalizedEmail) {
        return studentRepository.existsByEmail(normalizedEmail);
    }

    @Override
    public List<UserAccount> findAll() {
        return studentRepository.findAll().stream().map(this::mapToRecord).collect(Collectors.toList());
    }

    @Override
    public UserAccount create(String fullName, String normalizedEmail, String passwordHash) {
        Student student = Student.builder()
                .fullName(fullName)
                .email(normalizedEmail) // Already normalized by AuthService
                .password(passwordHash)
                .university(resolveDefaultUniversity())
                .geniePoints(0)
                .streakCount(0)
                .lastStudyDate(null)
                .authProvider("LOCAL")
                .role(Role.STUDENT)
                .status(AccountStatus.ACTIVE)
                .emailVerified(false)
                .build();
        try {
            Student saved = studentRepository.saveAndFlush(student);
            return mapToRecord(saved);
        } catch (DataIntegrityViolationException e) {
            throw new DuplicateResourceException("Email already exists");
        }
    }

    @Override
    public UserAccount findOrCreateOAuthUser(String fullName, String normalizedEmail, String provider, String providerId, String avatarUrl) {
        Optional<Student> existing = studentRepository.findByEmail(normalizedEmail);
        if (existing.isPresent()) {
            Student student = existing.get();
            boolean changed = false;
            if (student.getAuthProvider() == null || student.getAuthProvider().equalsIgnoreCase("LOCAL")) {
                student.setAuthProvider(provider);
                changed = true;
            }
            if (providerId != null && student.getProviderId() == null) {
                student.setProviderId(providerId);
                changed = true;
            }
            if (avatarUrl != null && student.getAvatarUrl() == null) {
                student.setAvatarUrl(avatarUrl);
                changed = true;
            }
            if (!student.isEmailVerified()) {
                student.setEmailVerified(true);
                changed = true;
            }
            if (changed) {
                student = studentRepository.save(student);
            }
            return mapToRecord(student);
        }

        // Create new student with OAuth provider details
        String randomPasswordHash = new BCryptPasswordEncoder().encode(UUID.randomUUID().toString());
        Student newStudent = Student.builder()
                .fullName((fullName != null && !fullName.isBlank()) ? fullName : normalizedEmail.split("@")[0])
                .email(normalizedEmail)
                .password(randomPasswordHash)
                .university(resolveDefaultUniversity())
                .authProvider(provider)
                .providerId(providerId)
                .avatarUrl(avatarUrl)
                .geniePoints(0)
                .streakCount(0)
                .longestStreakDays(0)
                .role(Role.STUDENT)
                .status(AccountStatus.ACTIVE)
                .emailVerified(true)
                .build();

        Student saved = studentRepository.saveAndFlush(newStudent);
        return mapToRecord(saved);
    }

    @Override
    public void updatePassword(String normalizedEmail, String newPasswordHash) {
        studentRepository.findByEmail(normalizedEmail).ifPresent(student -> {
            student.setPassword(newPasswordHash);
            studentRepository.saveAndFlush(student);
        });
    }

    @Override
    public void updatePasswordById(Long userId, String newPasswordHash) {
        studentRepository.findById(userId).ifPresent(student -> {
            student.setPassword(newPasswordHash);
            studentRepository.saveAndFlush(student);
        });
    }

    @Override
    public void updateFullName(Long userId, String fullName) {
        updateFullName(userId, fullName, Instant.now());
    }

    @Override
    public void updateFullName(Long userId, String fullName, Instant fullNameUpdatedAt) {
        studentRepository.findById(userId).ifPresent(student -> {
            student.setFullName(fullName);
            student.setFullNameUpdatedAt(
                    fullNameUpdatedAt != null
                            ? LocalDateTime.ofInstant(fullNameUpdatedAt, ZoneOffset.UTC)
                            : null
            );
            studentRepository.saveAndFlush(student);
        });
    }

    @Override
    public void updateTimezone(Long userId, String timezone) {
        studentRepository.findById(userId).ifPresent(student -> {
            student.setTimezone(timezone);
            studentRepository.saveAndFlush(student);
        });
    }

    @Override
    public void updateCollege(Long userId, String college) {
        studentRepository.findById(userId).ifPresent(student -> {
            student.setCollege(college);
            studentRepository.saveAndFlush(student);
        });
    }

    @Override
    public void updateAvatar(Long userId, String avatarUrl, String avatarPath, Instant avatarUpdatedAt) {
        studentRepository.findById(userId).ifPresent(student -> {
            student.setAvatarUrl(avatarUrl);
            student.setAvatarPath(avatarPath);
            student.setAvatarUpdatedAt(
                    avatarUpdatedAt != null
                            ? LocalDateTime.ofInstant(avatarUpdatedAt, ZoneOffset.UTC)
                            : null
            );
            studentRepository.saveAndFlush(student);
        });
    }

    @Override
    public void updateRole(Long userId, Role role) {
        studentRepository.findById(userId).ifPresent(student -> {
            student.setRole(role != null ? role : Role.STUDENT);
            studentRepository.saveAndFlush(student);
        });
    }

    @Override
    public void updateStatus(Long userId, AccountStatus status) {
        studentRepository.findById(userId).ifPresent(student -> {
            student.setStatus(status != null ? status : AccountStatus.ACTIVE);
            studentRepository.saveAndFlush(student);
        });
    }

    @Override
    public void updateEmailVerificationOtp(Long userId, String otpHash, Instant expiresAt, Instant sentAt) {
        studentRepository.findById(userId).ifPresent(student -> {
            student.setVerificationOtpHash(otpHash);
            student.setVerificationOtpExpiresAt(expiresAt != null ? LocalDateTime.ofInstant(expiresAt, ZoneOffset.UTC) : null);
            student.setVerificationOtpSentAt(sentAt != null ? LocalDateTime.ofInstant(sentAt, ZoneOffset.UTC) : null);
            studentRepository.saveAndFlush(student);
        });
    }

    @Override
    public Optional<EmailVerificationState> findEmailVerificationState(String normalizedEmail) {
        return studentRepository.findByEmail(normalizedEmail).map(student -> new EmailVerificationState(
                student.getId(),
                student.getFullName(),
                student.getEmail(),
                student.isEmailVerified(),
                student.getVerificationOtpHash(),
                student.getVerificationOtpExpiresAt() != null ? student.getVerificationOtpExpiresAt().toInstant(ZoneOffset.UTC) : null,
                student.getVerificationOtpSentAt() != null ? student.getVerificationOtpSentAt().toInstant(ZoneOffset.UTC) : null
        ));
    }

    @Override
    public void markEmailVerified(Long userId) {
        studentRepository.findById(userId).ifPresent(student -> {
            student.setEmailVerified(true);
            student.setVerificationOtpHash(null);
            student.setVerificationOtpExpiresAt(null);
            student.setVerificationOtpSentAt(null);
            studentRepository.saveAndFlush(student);
        });
    }
}
