package com.studygenie.backend.service.browse;

import com.studygenie.backend.dto.browse.CollegeDto;
import com.studygenie.backend.entity.College;
import com.studygenie.backend.entity.University;
import com.studygenie.backend.exception.ResourceNotFoundException;
import com.studygenie.backend.repository.CollegeRepository;
import com.studygenie.backend.repository.UniversityRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.stream.Collectors;

@Service
public class CollegeService {

    private static final long CACHE_TTL_MS = 10 * 60_000L;
    private record CachedColleges(long timestamp, List<CollegeDto> data) {}
    private final java.util.Map<Long, CachedColleges> collegesCache = new java.util.concurrent.ConcurrentHashMap<>();

    private final CollegeRepository collegeRepository;
    private final UniversityRepository universityRepository;

    public CollegeService(CollegeRepository collegeRepository, UniversityRepository universityRepository) {
        this.collegeRepository = collegeRepository;
        this.universityRepository = universityRepository;
    }

    @Transactional(readOnly = true)
    public List<CollegeDto> getCollegesByUniversity(Long universityId) {
        CachedColleges cached = collegesCache.get(universityId);
        if (cached != null && (System.currentTimeMillis() - cached.timestamp() < CACHE_TTL_MS)) {
            return cached.data();
        }
        if (!universityRepository.existsById(universityId)) {
            throw new ResourceNotFoundException("University not found");
        }
        List<CollegeDto> list = collegeRepository.findByUniversityId(universityId).stream()
                .map(c -> new CollegeDto(c.getId(), c.getName(), c.getNameAr(), c.getUniversity().getId()))
                .collect(Collectors.toList());
        collegesCache.put(universityId, new CachedColleges(System.currentTimeMillis(), list));
        return list;
    }

    @Transactional
    public CollegeDto createCollege(Long universityId, String name) {
        if (name == null || name.trim().isEmpty()) {
            throw new IllegalArgumentException("College name cannot be empty");
        }
        String trimmed = name.trim();
        University uni = universityRepository.findById(universityId)
                .orElseThrow(() -> new ResourceNotFoundException("University not found"));

        List<College> existing = collegeRepository.findByUniversityId(universityId);
        for (College c : existing) {
            boolean matchesEn = c.getName() != null && c.getName().equalsIgnoreCase(trimmed);
            boolean matchesAr = c.getNameAr() != null && c.getNameAr().equalsIgnoreCase(trimmed);
            if (matchesEn || matchesAr) {
                return new CollegeDto(c.getId(), c.getName(), c.getNameAr(), uni.getId());
            }
        }

        College college = collegeRepository.save(College.builder().name(trimmed).university(uni).build());
        collegesCache.remove(universityId);
        return new CollegeDto(college.getId(), college.getName(), college.getNameAr(), uni.getId());
    }
}
