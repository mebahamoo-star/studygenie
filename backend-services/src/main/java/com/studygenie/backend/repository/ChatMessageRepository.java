package com.studygenie.backend.repository;

import com.studygenie.backend.entity.ChatMessage;
import com.studygenie.backend.entity.enums.ChatMessageType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface ChatMessageRepository extends JpaRepository<ChatMessage, Long> {

    Optional<ChatMessage> findByIdAndCourseId(Long id, Long courseId);

    @Query("""
            SELECT m FROM ChatMessage m
            LEFT JOIN FETCH m.topic t
            LEFT JOIN FETCH m.course c
            WHERE m.id = :id AND m.course.id = :courseId
            """)
    Optional<ChatMessage> findByIdAndCourseIdWithTopic(@Param("id") Long id, @Param("courseId") Long courseId);

    @Query("""
            SELECT m FROM ChatMessage m
            LEFT JOIN FETCH m.sender s
            LEFT JOIN FETCH m.topic t
            WHERE m.course.id = :courseId
              AND m.deletedAt IS NULL
              AND m.parentId IS NULL
              AND (:type IS NULL OR m.type = :type)
              AND (:topicId IS NULL OR m.topic.id = :topicId)
            ORDER BY m.createdAt DESC, m.id DESC
            """)
    Page<ChatMessage> findTopLevelMessages(
            @Param("courseId") Long courseId,
            @Param("type") ChatMessageType type,
            @Param("topicId") Long topicId,
            Pageable pageable
    );

    @Query("""
            SELECT m FROM ChatMessage m
            LEFT JOIN FETCH m.sender s
            LEFT JOIN FETCH m.topic t
            WHERE m.course.id = :courseId
              AND m.parentId = :parentId
              AND m.deletedAt IS NULL
            ORDER BY m.createdAt ASC, m.id ASC
            """)
    List<ChatMessage> findRepliesByParentId(@Param("courseId") Long courseId, @Param("parentId") Long parentId);

    @Query("""
            SELECT m FROM ChatMessage m
            LEFT JOIN FETCH m.sender s
            LEFT JOIN FETCH m.topic t
            WHERE m.course.id = :courseId
              AND m.id > :afterId
              AND m.deletedAt IS NULL
            ORDER BY m.id ASC
            """)
    List<ChatMessage> findMissedMessages(@Param("courseId") Long courseId, @Param("afterId") Long afterId);

    @Query("""
            SELECT m FROM ChatMessage m
            LEFT JOIN FETCH m.sender s
            LEFT JOIN FETCH m.topic t
            WHERE m.course.id = :courseId
              AND m.pinned = true
              AND m.deletedAt IS NULL
            ORDER BY m.createdAt DESC, m.id DESC
            """)
    List<ChatMessage> findPinnedMessages(@Param("courseId") Long courseId);

    @Query("""
            SELECT m.parentId, COUNT(m)
            FROM ChatMessage m
            WHERE m.parentId IN :parentIds
              AND m.deletedAt IS NULL
            GROUP BY m.parentId
            """)
    List<Object[]> countRepliesByParentIds(@Param("parentIds") Collection<Long> parentIds);

    @Query("""
            SELECT m.sender.id, m.sender.fullName, m.sender.avatarUrl, COUNT(m)
            FROM ChatMessage m
            WHERE m.course.id = :courseId
              AND m.isAnswer = true
              AND m.deletedAt IS NULL
              AND m.sender IS NOT NULL
              AND m.type <> com.studygenie.backend.entity.enums.ChatMessageType.BOT
            GROUP BY m.sender.id, m.sender.fullName, m.sender.avatarUrl
            ORDER BY COUNT(m) DESC
            """)
    List<Object[]> findTopHelpers(@Param("courseId") Long courseId, Pageable pageable);

    @Query("""
            SELECT COUNT(m)
            FROM ChatMessage m
            WHERE m.course.id = :courseId
              AND m.deletedAt IS NULL
              AND (m.sender IS NULL OR m.sender.id <> :senderId)
            """)
    long countUnreadAll(@Param("courseId") Long courseId, @Param("senderId") Long senderId);

    @Query("""
            SELECT COUNT(m)
            FROM ChatMessage m
            WHERE m.course.id = :courseId
              AND m.deletedAt IS NULL
              AND m.createdAt > :after
              AND (m.sender IS NULL OR m.sender.id <> :senderId)
            """)
    long countUnreadAfter(
            @Param("courseId") Long courseId,
            @Param("after") LocalDateTime after,
            @Param("senderId") Long senderId
    );

    @Modifying
    @Query("DELETE FROM ChatMessage m WHERE m.createdAt < :cutoff")
    int deleteOlderThan(@Param("cutoff") LocalDateTime cutoff);

    List<ChatMessage> findBySenderId(Long senderId);
}
