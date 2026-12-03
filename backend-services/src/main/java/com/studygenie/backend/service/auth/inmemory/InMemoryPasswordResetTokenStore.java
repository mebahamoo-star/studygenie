package com.studygenie.backend.service.auth.inmemory;

import com.studygenie.backend.service.auth.PasswordResetTokenRecord;
import com.studygenie.backend.service.auth.PasswordResetTokenStore;

import java.util.Comparator;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class InMemoryPasswordResetTokenStore implements PasswordResetTokenStore {

    private final Map<Long, PasswordResetTokenRecord> tokens = new ConcurrentHashMap<>();
    private final AtomicLong idGenerator = new AtomicLong(1);

    @Override
    public PasswordResetTokenRecord save(PasswordResetTokenRecord record) {
        long id = record.id() != null ? record.id() : idGenerator.getAndIncrement();
        PasswordResetTokenRecord stored = new PasswordResetTokenRecord(
                id, record.userId(), record.tokenHash(), record.createdAt(), record.expiresAt(), record.used()
        );
        tokens.put(id, stored);
        return stored;
    }

    @Override
    public Optional<PasswordResetTokenRecord> findLatestActiveByUserId(Long userId) {
        return tokens.values().stream()
                .filter(t -> t.userId().equals(userId) && !t.used())
                .max(Comparator.comparing(PasswordResetTokenRecord::createdAt).thenComparing(PasswordResetTokenRecord::id));
    }

    @Override
    public void markUsed(Long id) {
        tokens.computeIfPresent(id, (k, existing) -> new PasswordResetTokenRecord(
                existing.id(), existing.userId(), existing.tokenHash(), existing.createdAt(), existing.expiresAt(), true
        ));
    }

    @Override
    public void invalidateAllForUser(Long userId) {
        tokens.replaceAll((id, existing) -> existing.userId().equals(userId) && !existing.used()
                ? new PasswordResetTokenRecord(existing.id(), existing.userId(), existing.tokenHash(), existing.createdAt(), existing.expiresAt(), true)
                : existing);
    }
}
