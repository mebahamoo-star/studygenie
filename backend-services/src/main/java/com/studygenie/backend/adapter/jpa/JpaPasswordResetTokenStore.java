package com.studygenie.backend.adapter.jpa;

import com.studygenie.backend.entity.PasswordResetToken;
import com.studygenie.backend.entity.Student;
import com.studygenie.backend.repository.PasswordResetTokenRepository;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.service.auth.PasswordResetTokenRecord;
import com.studygenie.backend.service.auth.PasswordResetTokenStore;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Optional;

@Service
public class JpaPasswordResetTokenStore implements PasswordResetTokenStore {

    private final PasswordResetTokenRepository tokenRepository;
    private final StudentRepository studentRepository;

    public JpaPasswordResetTokenStore(PasswordResetTokenRepository tokenRepository, StudentRepository studentRepository) {
        this.tokenRepository = tokenRepository;
        this.studentRepository = studentRepository;
    }

    private PasswordResetTokenRecord mapToRecord(PasswordResetToken entity) {
        Instant createdAt = entity.getCreatedAt() != null
                ? entity.getCreatedAt().toInstant(ZoneOffset.UTC)
                : Instant.now();
        return new PasswordResetTokenRecord(
                entity.getId(),
                entity.getStudent().getId(),
                entity.getTokenHash(),
                createdAt,
                entity.getExpiresAt().toInstant(ZoneOffset.UTC),
                entity.getUsed()
        );
    }

    @Override
    @Transactional
    public PasswordResetTokenRecord save(PasswordResetTokenRecord record) {
        Student student = studentRepository.findById(record.userId())
                .orElseThrow(() -> new IllegalArgumentException("User not found"));

        PasswordResetToken entity = record.id() != null
                ? tokenRepository.findById(record.id()).orElse(new PasswordResetToken())
                : new PasswordResetToken();

        entity.setStudent(student);
        entity.setTokenHash(record.tokenHash());
        entity.setExpiresAt(LocalDateTime.ofInstant(record.expiresAt(), ZoneOffset.UTC));
        entity.setUsed(record.used());

        return mapToRecord(tokenRepository.save(entity));
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<PasswordResetTokenRecord> findLatestActiveByUserId(Long userId) {
        return tokenRepository.findTopByStudentIdAndUsedFalseOrderByCreatedAtDesc(userId)
                .map(this::mapToRecord);
    }

    @Override
    @Transactional
    public void markUsed(Long id) {
        tokenRepository.findById(id).ifPresent(entity -> {
            entity.setUsed(true);
            tokenRepository.save(entity);
        });
    }

    @Override
    @Transactional
    public void invalidateAllForUser(Long userId) {
        tokenRepository.invalidateAllForUser(userId);
    }
}
