package com.studygenie.backend.dto.browse;

import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.entity.enums.CourseType;

public record CourseDto(Long id, String name, Long collegeId, CourseStatus status, CourseType courseType) {
    public CourseDto(Long id, String name, Long collegeId, CourseStatus status) {
        this(id, name, collegeId, status, CourseType.THEORY);
    }
}
