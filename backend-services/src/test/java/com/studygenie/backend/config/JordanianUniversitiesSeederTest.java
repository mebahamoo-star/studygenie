package com.studygenie.backend.config;

import com.studygenie.backend.dto.browse.CollegeDto;
import com.studygenie.backend.dto.browse.UniversityDto;
import com.studygenie.backend.service.browse.CollegeService;
import com.studygenie.backend.service.browse.UniversityService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("dev")
class JordanianUniversitiesSeederTest {

    @Autowired private JordanianUniversitiesSeeder seeder;
    @Autowired private UniversityService universityService;
    @Autowired private CollegeService collegeService;

    @Test
    void seedsAll28JordanianUniversitiesAndTheirCollegesInEnglishAndArabic() {
        List<UniversityDto> allUnis = universityService.getAllUniversities();
        Map<String, UniversityDto> byArabicName = allUnis.stream()
                .filter(u -> u.nameAr() != null)
                .collect(Collectors.toMap(UniversityDto::nameAr, u -> u, (a, b) -> a));

        assertThat(byArabicName).hasSize(28);
        assertThat(byArabicName).containsKeys(
                "الجامعة الأردنية",
                "جامعة اليرموك",
                "جامعة مؤتة",
                "جامعة العلوم والتكنولوجيا الأردنية",
                "الجامعة الهاشمية",
                "جامعة آل البيت",
                "جامعة البلقاء التطبيقية",
                "جامعة الحسين بن طلال",
                "جامعة الطفيلة التقنية",
                "الجامعة الألمانية الأردنية",
                "جامعة عمان العربية",
                "جامعة الشرق الأوسط",
                "جامعة فيلادلفيا",
                "جامعة الزيتونة الأردنية",
                "جامعة الإسراء",
                "جامعة العلوم التطبيقية الخاصة",
                "جامعة البترا",
                "جامعة عمان الأهلية",
                "جامعة الزرقاء",
                "جامعة جرش",
                "جامعة إربد الأهلية",
                "جامعة جدارا",
                "جامعة الأميرة سمية للتكنولوجيا",
                "الجامعة الأمريكية في مادبا",
                "جامعة العلوم الإسلامية العالمية",
                "جامعة الحسين التقنية",
                "جامعة العقبة للتكنولوجيا",
                "جامعة عجلون الوطنية"
        );

        // Verify college counts & bilingual names for key universities
        assertCollegesCount(byArabicName.get("الجامعة الأردنية"), 18);
        assertCollegesCount(byArabicName.get("جامعة اليرموك"), 15);
        assertCollegesCount(byArabicName.get("جامعة مؤتة"), 12);
        assertCollegesCount(byArabicName.get("جامعة العلوم والتكنولوجيا الأردنية"), 10);
        assertCollegesCount(byArabicName.get("الجامعة الهاشمية"), 8);
        assertCollegesCount(byArabicName.get("جامعة آل البيت"), 7);
        assertCollegesCount(byArabicName.get("جامعة البلقاء التطبيقية"), 10);
        assertCollegesCount(byArabicName.get("جامعة الحسين التقنية"), 3);

        // Verify idempotency on re-run
        seeder.seedJordanianUniversities();
        long countAfterRerun = universityService.getAllUniversities().stream()
                .filter(u -> u.nameAr() != null)
                .count();
        assertThat(countAfterRerun).isEqualTo(28);
    }

    private void assertCollegesCount(UniversityDto uni, int expectedCount) {
        assertThat(uni).isNotNull();
        assertThat(uni.name()).isNotBlank();
        List<CollegeDto> colleges = collegeService.getCollegesByUniversity(uni.id());
        assertThat(colleges).hasSize(expectedCount);
        assertThat(colleges).allSatisfy(c -> {
            assertThat(c.name()).isNotBlank();
            assertThat(c.nameAr()).isNotBlank();
            assertThat(c.universityId()).isEqualTo(uni.id());
        });
    }
}
