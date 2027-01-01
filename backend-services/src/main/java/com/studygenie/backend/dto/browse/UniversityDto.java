package com.studygenie.backend.dto.browse;

public record UniversityDto(Long id, String name, String nameAr, String city, String type) {
    public UniversityDto(Long id, String name) {
        this(id, name, null, null, null);
    }

    public UniversityDto(Long id, String name, String city) {
        this(id, name, null, city, null);
    }
}
