package com.studygenie.backend.service.browse;

import com.studygenie.backend.dto.browse.UniversityDto;
import com.studygenie.backend.entity.University;
import com.studygenie.backend.exception.ResourceNotFoundException;
import com.studygenie.backend.repository.UniversityRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.stream.Collectors;

@Service
public class UniversityService {

    private static final long CACHE_TTL_MS = 10 * 60_000L;
    private record CachedList(long timestamp, List<UniversityDto> data) {}
    private volatile CachedList allCache;

    private final UniversityRepository universityRepository;

    public UniversityService(UniversityRepository universityRepository) {
        this.universityRepository = universityRepository;
    }

    @Transactional(readOnly = true)
    public List<UniversityDto> getAllUniversities() {
        CachedList cached = allCache;
        if (cached != null && (System.currentTimeMillis() - cached.timestamp() < CACHE_TTL_MS)) {
            return cached.data();
        }
        List<UniversityDto> list = universityRepository.findAll().stream()
                .map(this::toDto)
                .collect(Collectors.toList());
        allCache = new CachedList(System.currentTimeMillis(), list);
        return list;
    }

    @Transactional(readOnly = true)
    public UniversityDto getUniversity(Long id) {
        University u = universityRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("University not found"));
        return toDto(u);
    }

    @Transactional
    public UniversityDto createUniversity(String name, String city) {
        if (name == null || name.trim().isEmpty()) {
            throw new IllegalArgumentException("University name cannot be empty");
        }
        String trimmed = name.trim();
        String trimmedCity = (city != null && !city.trim().isEmpty()) ? city.trim() : null;
        List<University> existing = universityRepository.findAll();
        for (University u : existing) {
            boolean matchesEn = u.getName() != null && u.getName().equalsIgnoreCase(trimmed);
            boolean matchesAr = u.getNameAr() != null && u.getNameAr().equalsIgnoreCase(trimmed);
            if (matchesEn || matchesAr) {
                if (trimmedCity != null && (u.getCity() == null || !u.getCity().equalsIgnoreCase(trimmedCity))) {
                    u.setCity(trimmedCity);
                    universityRepository.save(u);
                }
                return toDto(u);
            }
        }
        University created = universityRepository.save(University.builder().name(trimmed).city(trimmedCity).build());
        allCache = null;
        return toDto(created);
    }

    private UniversityDto toDto(University u) {
        return new UniversityDto(u.getId(), u.getName(), u.getNameAr(), u.getCity(), u.getType());
    }

    @Transactional
    public UniversityDto createUniversity(String name) {
        return createUniversity(name, null);
    }
}
