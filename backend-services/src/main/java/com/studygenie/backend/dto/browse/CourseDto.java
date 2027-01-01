package com.studygenie.backend.dto.browse;

import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.entity.enums.CourseType;

import java.time.LocalDateTime;

public record CourseDto(
        Long id,
        String name,
        Long collegeId,
        CourseStatus status,
        CourseType courseType,
        Long ownerId,
        LocalDateTime archivedAt,
        LocalDateTime deletedAt,
        long memberCount,
        boolean readOnly
) {
    public CourseDto(Long id, String name, Long collegeId, CourseStatus status) {
        this(id, name, collegeId, status, CourseType.THEORY, null, null, null, 0L, false);
    }

    public CourseDto(Long id, String name, Long collegeId, CourseStatus status, CourseType courseType) {
        this(id, name, collegeId, status, courseType, null, null, null, 0L, false);
    }
}
