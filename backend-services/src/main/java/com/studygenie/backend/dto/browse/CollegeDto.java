package com.studygenie.backend.dto.browse;

public record CollegeDto(Long id, String name, String nameAr, Long universityId) {
    public CollegeDto(Long id, String name, Long universityId) {
        this(id, name, null, universityId);
    }
}
