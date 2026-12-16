package com.studygenie.backend.repository;

import com.studygenie.backend.entity.Notification;
import com.studygenie.backend.entity.enums.NotificationType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface NotificationRepository extends JpaRepository<Notification, Long> {

    List<Notification> findByRecipientIdOrderByUpdatedAtDesc(Long recipientId, Pageable pageable);

    Optional<Notification> findByIdAndRecipientId(Long id, Long recipientId);

    Optional<Notification> findFirstByRecipientIdAndTypeAndCourseIdAndChannelAndReadFalseOrderByUpdatedAtDesc(
            Long recipientId,
            NotificationType type,
            Long courseId,
            String channel
    );

    long countByRecipientIdAndReadFalse(Long recipientId);

    @Modifying
    @Query("UPDATE Notification n SET n.read = true WHERE n.recipientId = :recipientId AND n.read = false")
    int markAllAsReadByRecipientId(@Param("recipientId") Long recipientId);

    @Modifying
    @Query("UPDATE Notification n SET n.read = true WHERE n.recipientId = :recipientId AND n.type = :type AND n.courseId = :courseId AND n.channel = :channel AND n.read = false")
    int markChatChannelAsRead(
            @Param("recipientId") Long recipientId,
            @Param("type") NotificationType type,
            @Param("courseId") Long courseId,
            @Param("channel") String channel
    );
}
