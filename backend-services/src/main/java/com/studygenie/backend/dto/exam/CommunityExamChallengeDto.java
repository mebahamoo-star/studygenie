package com.studygenie.backend.dto.exam;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.time.LocalDate;
import java.util.List;

public record CommunityExamChallengeDto(
    @JsonProperty("id") Long id,
    @JsonProperty("course_id") Long courseId,
    @JsonProperty("course_name") String courseName,
    @JsonProperty("exam_type") String examType,
    @JsonProperty("exam_date") LocalDate examDate,
    @JsonProperty("professor") String professor,
    @JsonProperty("uploader_id") Long uploaderId,
    @JsonProperty("uploader_name") String uploaderName,
    @JsonProperty("university_name") String universityName,
    @JsonProperty("college_id") Long collegeId,
    @JsonProperty("college_name") String collegeName,
    @JsonProperty("has_syllabus") boolean hasSyllabus,
    @JsonProperty("chapters_count") int chaptersCount,
    @JsonProperty("topics_count") int topicsCount,
    @JsonProperty("estimated_review_hours") double estimatedReviewHours,
    @JsonProperty("peer_count") int peerCount,
    @JsonProperty("is_joined") boolean isJoined,
    @JsonProperty("exams") List<ChallengeExamItem> exams,
    @JsonProperty("activity") ChallengeActivityDto activity
) {
    public record ChallengeExamItem(
        @JsonProperty("id") Long id,
        @JsonProperty("exam_type") String examType,
        @JsonProperty("exam_date") LocalDate examDate,
        @JsonProperty("professor") String professor
    ) {}

    public record RecentJoinerDto(
        @JsonProperty("id") Long id,
        @JsonProperty("display_name") String displayName,
        @JsonProperty("avatar_url") String avatarUrl
    ) {}

    public record ChallengeActivityDto(
        @JsonProperty("joined_count") int joinedCount,
        @JsonProperty("recent_joiners") List<RecentJoinerDto> recentJoiners,
        @JsonProperty("active_last_24h_count") int activeLast24hCount,
        @JsonProperty("average_progress_percent") Integer averageProgressPercent
    ) {}

    public CommunityExamChallengeDto(
        Long id, Long courseId, String courseName, String examType, LocalDate examDate,
        String professor, Long uploaderId, String uploaderName, String universityName,
        String collegeName, boolean hasSyllabus, int chaptersCount, int peerCount, boolean isJoined
    ) {
        this(id, courseId, courseName, examType, examDate, professor, uploaderId, uploaderName,
                universityName, null, collegeName, hasSyllabus, chaptersCount, chaptersCount, 0.0,
                peerCount, isJoined, List.of(), null);
    }
}
