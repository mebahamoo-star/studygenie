package com.studygenie.backend.repository;

import com.studygenie.backend.entity.GenieAnswerCache;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface GenieAnswerCacheRepository extends JpaRepository<GenieAnswerCache, Long> {
    Optional<GenieAnswerCache> findByCourseIdAndTopicScopeAndNormalizedQuestionHashAndContentHash(
            Long courseId,
            String topicScope,
            String normalizedQuestionHash,
            String contentHash
    );
}
