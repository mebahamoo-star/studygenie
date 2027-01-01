package com.studygenie.backend.repository;

import com.studygenie.backend.entity.FlashcardReview;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

@Repository
public interface FlashcardReviewRepository extends JpaRepository<FlashcardReview, Long> {
    List<FlashcardReview> findByStudentIdAndNextReviewDateLessThanEqual(Long studentId, LocalDate date);
    Optional<FlashcardReview> findByStudentIdAndFlashcardId(Long studentId, Long flashcardId);
    List<FlashcardReview> findByFlashcardId(Long flashcardId);

    @Query("SELECT r FROM FlashcardReview r JOIN FETCH r.flashcard f WHERE r.student.id = :studentId AND r.nextReviewDate <= :date")
    List<FlashcardReview> findByStudentIdAndNextReviewDateLessThanEqualWithFlashcard(@Param("studentId") Long studentId, @Param("date") LocalDate date);

    @Query("SELECT r FROM FlashcardReview r JOIN FETCH r.flashcard f WHERE r.student.id = :studentId AND (f.kitId = :kitId OR f.topic.id = :topicId)")
    List<FlashcardReview> findByStudentIdAndKitOrTopic(@Param("studentId") Long studentId, @Param("kitId") String kitId, @Param("topicId") Long topicId);
}
