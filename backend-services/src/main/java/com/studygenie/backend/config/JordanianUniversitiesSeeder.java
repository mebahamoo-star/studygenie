package com.studygenie.backend.config;

import com.studygenie.backend.entity.College;
import com.studygenie.backend.entity.University;
import com.studygenie.backend.repository.CollegeRepository;
import com.studygenie.backend.repository.UniversityRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Locale;

/**
 * Idempotently seeds all 28 Jordanian universities (public & private) and their associated colleges
 * in both English and Arabic.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class JordanianUniversitiesSeeder {

    private final UniversityRepository universityRepository;
    private final CollegeRepository collegeRepository;

    private record CollegeSeed(String nameEn, String nameAr) {}
    private record UniSeed(String nameEn, String nameAr, String type, String city, List<CollegeSeed> colleges) {}

    private static final List<UniSeed> JORDANIAN_UNIVERSITIES = List.of(
        new UniSeed("University of Jordan", "الجامعة الأردنية", "PUBLIC", "Amman", List.of(
            new CollegeSeed("School of Business", "كلية الأعمال"),
            new CollegeSeed("School of Arts", "كلية الآداب"),
            new CollegeSeed("School of Law", "كلية الحقوق"),
            new CollegeSeed("School of Sharia", "كلية الشريعة"),
            new CollegeSeed("School of Engineering", "كلية الهندسة"),
            new CollegeSeed("King Abdullah II School of Information Technology", "كلية الملك عبدالله الثاني لتكنولوجيا المعلومات"),
            new CollegeSeed("School of Science", "كلية العلوم"),
            new CollegeSeed("School of Agriculture", "كلية الزراعة"),
            new CollegeSeed("School of Sport Science", "كلية التربية الرياضية"),
            new CollegeSeed("School of Educational Sciences", "كلية العلوم التربوية"),
            new CollegeSeed("School of Arts and Design", "كلية الفنون والتصميم"),
            new CollegeSeed("School of Foreign Languages", "كلية اللغات الأجنبية"),
            new CollegeSeed("School of International Studies", "كلية الدراسات الدولية"),
            new CollegeSeed("School of Medicine", "كلية الطب"),
            new CollegeSeed("School of Dentistry", "كلية طب الأسنان"),
            new CollegeSeed("School of Pharmacy", "كلية الصيدلة"),
            new CollegeSeed("School of Nursing", "كلية التمريض"),
            new CollegeSeed("School of Rehabilitation Sciences", "كلية العلوم التأهيلية")
        )),
        new UniSeed("Yarmouk University", "جامعة اليرموك", "PUBLIC", "Irbid", List.of(
            new CollegeSeed("Faculty of Arts", "كلية الآداب"),
            new CollegeSeed("Faculty of Science", "كلية العلوم"),
            new CollegeSeed("Faculty of Economics and Administrative Sciences", "كلية الاقتصاد والعلوم الإدارية"),
            new CollegeSeed("Faculty of Sharia and Islamic Studies", "كلية الشريعة والدراسات الإسلامية"),
            new CollegeSeed("Faculty of Education", "كلية التربية"),
            new CollegeSeed("Faculty of Physical Education", "كلية التربية الرياضية"),
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Information Technology and Computer Sciences", "كلية تكنولوجيا المعلومات وعلوم الحاسوب"),
            new CollegeSeed("Hijjawi Faculty for Engineering Technology", "كلية الحجاوي للهندسة التكنولوجية"),
            new CollegeSeed("Faculty of Archaeology and Anthropology", "كلية الآثار والأنثروبولوجيا"),
            new CollegeSeed("Faculty of Fine Arts", "كلية الفنون الجميلة"),
            new CollegeSeed("Faculty of Mass Communication", "كلية الإعلام"),
            new CollegeSeed("Faculty of Law", "كلية القانون"),
            new CollegeSeed("Faculty of Medicine", "كلية الطب"),
            new CollegeSeed("Faculty of Dentistry", "كلية طب الأسنان")
        )),
        new UniSeed("Mutah University", "جامعة مؤتة", "PUBLIC", "Karak", List.of(
            new CollegeSeed("Faculty of Business", "كلية الأعمال"),
            new CollegeSeed("Faculty of Arts", "كلية الآداب"),
            new CollegeSeed("Faculty of Law", "كلية الحقوق"),
            new CollegeSeed("Faculty of Sharia", "كلية الشريعة"),
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Science", "كلية العلوم"),
            new CollegeSeed("Faculty of Information Technology", "كلية تكنولوجيا المعلومات"),
            new CollegeSeed("Faculty of Educational Sciences", "كلية العلوم التربوية"),
            new CollegeSeed("Faculty of Sport Sciences", "كلية التربية الرياضية"),
            new CollegeSeed("Faculty of Medicine", "كلية الطب"),
            new CollegeSeed("Faculty of Pharmacy", "كلية الصيدلة"),
            new CollegeSeed("Faculty of Nursing", "كلية التمريض")
        )),
        new UniSeed("Jordan University of Science and Technology", "جامعة العلوم والتكنولوجيا الأردنية", "PUBLIC", "Irbid", List.of(
            new CollegeSeed("Faculty of Medicine", "كلية الطب"),
            new CollegeSeed("Faculty of Dentistry", "كلية طب الأسنان"),
            new CollegeSeed("Faculty of Pharmacy", "كلية الصيدلة"),
            new CollegeSeed("Faculty of Nursing", "كلية التمريض"),
            new CollegeSeed("Faculty of Veterinary Medicine", "كلية الطب البيطري"),
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Science and Arts", "كلية العلوم والآداب"),
            new CollegeSeed("Faculty of Agriculture", "كلية الزراعة"),
            new CollegeSeed("Faculty of Computer and Information Technology", "كلية الحاسوب وتكنولوجيا المعلومات"),
            new CollegeSeed("Faculty of Applied Medical Sciences", "كلية العلوم الطبية التطبيقية")
        )),
        new UniSeed("The Hashemite University", "الجامعة الهاشمية", "PUBLIC", "Zarqa", List.of(
            new CollegeSeed("Faculty of Arts", "كلية الآداب"),
            new CollegeSeed("Faculty of Science", "كلية العلوم"),
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Educational Sciences", "كلية العلوم التربوية"),
            new CollegeSeed("Faculty of Economics and Administrative Sciences", "كلية الاقتصاد والعلوم الإدارية"),
            new CollegeSeed("Prince Al-Hussein Bin Abdullah II Faculty for Information Technology", "كلية الأمير الحسين بن عبدالله الثاني لتكنولوجيا المعلومات"),
            new CollegeSeed("Princess Aisha Bint Al-Hussein Faculty of Nursing and Health Sciences", "كلية الأميرة عائشة بنت الحسين للتمريض والعلوم الصحية"),
            new CollegeSeed("Faculty of Medicine", "كلية الطب")
        )),
        new UniSeed("Al al-Bayt University", "جامعة آل البيت", "PUBLIC", "Mafraq", List.of(
            new CollegeSeed("Faculty of Arts and Humanities", "كلية الآداب والعلوم الإنسانية"),
            new CollegeSeed("Faculty of Science", "كلية العلوم"),
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Economics and Administrative Sciences", "كلية الاقتصاد والعلوم الإدارية"),
            new CollegeSeed("Faculty of Sharia", "كلية الشريعة"),
            new CollegeSeed("Faculty of Educational Sciences", "كلية العلوم التربوية"),
            new CollegeSeed("Faculty of Computer and Information Technology", "كلية الحاسوب وتكنولوجيا المعلومات")
        )),
        new UniSeed("Al-Balqa Applied University", "جامعة البلقاء التطبيقية", "PUBLIC", "Salt", List.of(
            new CollegeSeed("Faculty of Engineering Technology", "كلية الهندسة التكنولوجية"),
            new CollegeSeed("Faculty of Technological Agriculture", "كلية الزراعة التكنولوجية"),
            new CollegeSeed("Prince Abdullah bin Ghazi Faculty of Science and Technology", "كلية الأمير عبدالله بن غازي للعلوم والتكنولوجيا"),
            new CollegeSeed("Faculty of Educational Sciences and Arts", "كلية العلوم التربوية والآداب"),
            new CollegeSeed("Princess Rahma University College", "كلية الأميرة رحمة الجامعية"),
            new CollegeSeed("Al-Huson University College", "كلية الحصن الجامعية"),
            new CollegeSeed("Ajloun University College", "كلية عجلون الجامعية"),
            new CollegeSeed("Irbid University College", "كلية إربد الجامعية"),
            new CollegeSeed("Ma'an University College", "كلية معان الجامعية"),
            new CollegeSeed("Al-Karak University College", "كلية الكرك الجامعية")
        )),
        new UniSeed("Al-Hussein Bin Talal University", "جامعة الحسين بن طلال", "PUBLIC", "Ma'an", List.of(
            new CollegeSeed("Faculty of Archaeology and Tourism", "كلية الآثار والسياحة"),
            new CollegeSeed("Faculty of Arts", "كلية الآداب"),
            new CollegeSeed("Faculty of Economics and Administrative Sciences", "كلية الاقتصاد والعلوم الإدارية"),
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Science", "كلية العلوم"),
            new CollegeSeed("Faculty of Educational Sciences", "كلية العلوم التربوية")
        )),
        new UniSeed("Tafila Technical University", "جامعة الطفيلة التقنية", "PUBLIC", "Tafila", List.of(
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Science", "كلية العلوم"),
            new CollegeSeed("Faculty of Business", "كلية الأعمال"),
            new CollegeSeed("Faculty of Educational Sciences", "كلية العلوم التربوية")
        )),
        new UniSeed("German Jordanian University", "الجامعة الألمانية الأردنية", "PUBLIC", "Amman / Madaba", List.of(
            new CollegeSeed("School of Applied Technical Sciences", "كلية العلوم التقنية التطبيقية"),
            new CollegeSeed("School of Natural Resources Engineering and Management", "كلية الهندسة الطبيعية وإدارة الموارد"),
            new CollegeSeed("School of Applied Medical Sciences", "كلية العلوم الطبية التطبيقية"),
            new CollegeSeed("School of Electrical Engineering and Information Technology", "كلية الهندسة الكهربائية وتكنولوجيا المعلومات"),
            new CollegeSeed("School of Management and Logistic Sciences", "كلية الإدارة وعلوم اللوجستيات"),
            new CollegeSeed("School of Architecture and Built Environment", "كلية العمارة والبيئة المبنية"),
            new CollegeSeed("School of Basic Sciences and Humanities", "كلية العلوم الأساسية والإنسانية")
        )),
        new UniSeed("Amman Arab University", "جامعة عمان العربية", "PRIVATE", "Amman", List.of(
            new CollegeSeed("College of Business", "كلية الأعمال"),
            new CollegeSeed("College of Law", "كلية الحقوق"),
            new CollegeSeed("College of Arts and Educational Sciences", "كلية الآداب والعلوم التربوية"),
            new CollegeSeed("College of Computer Sciences and Informatics", "كلية العلوم الحاسوبية والمعلوماتية"),
            new CollegeSeed("College of Engineering", "كلية الهندسة"),
            new CollegeSeed("College of Media", "كلية الإعلام")
        )),
        new UniSeed("Middle East University", "جامعة الشرق الأوسط", "PRIVATE", "Amman", List.of(
            new CollegeSeed("Faculty of Business", "كلية الأعمال"),
            new CollegeSeed("Faculty of Law", "كلية الحقوق"),
            new CollegeSeed("Faculty of Arts and Sciences", "كلية الآداب والعلوم"),
            new CollegeSeed("Faculty of Educational Sciences", "كلية العلوم التربوية"),
            new CollegeSeed("Faculty of Architecture and Design", "كلية العمارة والتصميم"),
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Information Technology", "كلية تكنولوجيا المعلومات"),
            new CollegeSeed("Faculty of Media", "كلية الإعلام")
        )),
        new UniSeed("Philadelphia University", "جامعة فيلادلفيا", "PRIVATE", "Amman - Jerash", List.of(
            new CollegeSeed("Faculty of Arts and Humanities", "كلية الآداب والفنون"),
            new CollegeSeed("Faculty of Administrative and Financial Sciences", "كلية العلوم الإدارية والمالية"),
            new CollegeSeed("Faculty of Law", "كلية الحقوق"),
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Information Technology", "كلية تكنولوجيا المعلومات"),
            new CollegeSeed("Faculty of Science", "كلية العلوم"),
            new CollegeSeed("Faculty of Pharmacy", "كلية الصيدلة"),
            new CollegeSeed("Faculty of Nursing", "كلية التمريض")
        )),
        new UniSeed("Al-Zaytoonah University of Jordan", "جامعة الزيتونة الأردنية", "PRIVATE", "Amman", List.of(
            new CollegeSeed("Faculty of Pharmacy", "كلية الصيدلة"),
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Science", "كلية العلوم"),
            new CollegeSeed("Faculty of Nursing", "كلية التمريض"),
            new CollegeSeed("Faculty of Information Technology", "كلية تكنولوجيا المعلومات"),
            new CollegeSeed("Faculty of Business", "كلية الأعمال"),
            new CollegeSeed("Faculty of Law", "كلية الحقوق"),
            new CollegeSeed("Faculty of Arts", "كلية الآداب"),
            new CollegeSeed("Faculty of Arts and Design", "كلية الفنون والتصميم")
        )),
        new UniSeed("Isra University", "جامعة الإسراء", "PRIVATE", "Amman", List.of(
            new CollegeSeed("Faculty of Business", "كلية الأعمال"),
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Information Technology", "كلية تكنولوجيا المعلومات"),
            new CollegeSeed("Faculty of Law", "كلية الحقوق"),
            new CollegeSeed("Faculty of Pharmacy", "كلية الصيدلة"),
            new CollegeSeed("Faculty of Allied Medical Sciences", "كلية العلوم الطبية المساندة"),
            new CollegeSeed("Faculty of Arts", "كلية الآداب"),
            new CollegeSeed("Faculty of Nursing", "كلية التمريض")
        )),
        new UniSeed("Applied Science Private University", "جامعة العلوم التطبيقية الخاصة", "PRIVATE", "Amman", List.of(
            new CollegeSeed("Faculty of Business", "كلية الأعمال"),
            new CollegeSeed("Faculty of Information Technology", "كلية تكنولوجيا المعلومات"),
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Pharmacy", "كلية الصيدلة"),
            new CollegeSeed("Faculty of Law", "كلية الحقوق"),
            new CollegeSeed("Faculty of Arts and Science", "كلية الآداب والعلوم"),
            new CollegeSeed("Faculty of Art and Design", "كلية الفنون والتصميم")
        )),
        new UniSeed("University of Petra", "جامعة البترا", "PRIVATE", "Amman", List.of(
            new CollegeSeed("Faculty of Pharmacy and Medical Sciences", "كلية الصيدلة والعلوم الطبية"),
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Information Technology", "كلية تكنولوجيا المعلومات"),
            new CollegeSeed("Faculty of Business", "كلية الأعمال"),
            new CollegeSeed("Faculty of Arts and Sciences", "كلية الآداب والعلوم"),
            new CollegeSeed("Faculty of Law", "كلية الحقوق"),
            new CollegeSeed("Faculty of Arts and Design", "كلية الفنون والتصميم")
        )),
        new UniSeed("Al-Ahliyya Amman University", "جامعة عمان الأهلية", "PRIVATE", "Amman - Salt", List.of(
            new CollegeSeed("Faculty of Arts and Sciences", "كلية الآداب والعلوم"),
            new CollegeSeed("Faculty of Business", "كلية الأعمال"),
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Information Technology", "كلية تكنولوجيا المعلومات"),
            new CollegeSeed("Faculty of Pharmacy", "كلية الصيدلة"),
            new CollegeSeed("Faculty of Nursing", "كلية التمريض"),
            new CollegeSeed("Faculty of Law", "كلية الحقوق"),
            new CollegeSeed("Faculty of Allied Medical Sciences", "كلية العلوم الطبية المساندة")
        )),
        new UniSeed("Zarqa University", "جامعة الزرقاء", "PRIVATE", "Zarqa", List.of(
            new CollegeSeed("Faculty of Engineering and Technology", "كلية الهندسة والتكنولوجيا"),
            new CollegeSeed("Faculty of Arts", "كلية الآداب"),
            new CollegeSeed("Faculty of Business", "كلية الأعمال"),
            new CollegeSeed("Faculty of Law", "كلية الحقوق"),
            new CollegeSeed("Faculty of Information Technology", "كلية تكنولوجيا المعلومات"),
            new CollegeSeed("Faculty of Science", "كلية العلوم"),
            new CollegeSeed("Faculty of Allied Medical Sciences", "كلية العلوم الطبية المساندة")
        )),
        new UniSeed("Jerash University", "جامعة جرش", "PRIVATE", "Jerash", List.of(
            new CollegeSeed("Faculty of Arts", "كلية الآداب"),
            new CollegeSeed("Faculty of Sharia", "كلية الشريعة"),
            new CollegeSeed("Faculty of Business and Administrative Sciences", "كلية الأعمال والعلوم الإدارية"),
            new CollegeSeed("Faculty of Law", "كلية الحقوق"),
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Computer Science and Information Technology", "كلية الحاسوب وتكنولوجيا المعلومات"),
            new CollegeSeed("Faculty of Pharmacy", "كلية الصيدلة")
        )),
        new UniSeed("Irbid National University", "جامعة إربد الأهلية", "PRIVATE", "Irbid", List.of(
            new CollegeSeed("Faculty of Business", "كلية الأعمال"),
            new CollegeSeed("Faculty of Law", "كلية الحقوق"),
            new CollegeSeed("Faculty of Arts and Science", "كلية الآداب والعلوم"),
            new CollegeSeed("Faculty of Pharmacy", "كلية الصيدلة"),
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Information Technology", "كلية تكنولوجيا المعلومات"),
            new CollegeSeed("Faculty of Nursing", "كلية التمريض")
        )),
        new UniSeed("Jadara University", "جامعة جدارا", "PRIVATE", "Irbid", List.of(
            new CollegeSeed("Faculty of Business", "كلية الأعمال"),
            new CollegeSeed("Faculty of Arts", "كلية الآداب"),
            new CollegeSeed("Faculty of Law", "كلية الحقوق"),
            new CollegeSeed("Faculty of Science and Engineering", "كلية العلوم والهندسة"),
            new CollegeSeed("Faculty of Information Technology", "كلية تكنولوجيا المعلومات")
        )),
        new UniSeed("Princess Sumaya University for Technology", "جامعة الأميرة سمية للتكنولوجيا", "PRIVATE", "Amman", List.of(
            new CollegeSeed("King Talal School of Business Technology", "كلية الملك طلال لتكنولوجيا الأعمال"),
            new CollegeSeed("King Hussein School of Computing Sciences", "كلية الملك الحسين لعلوم الحاسوب"),
            new CollegeSeed("King Abdullah II School of Engineering", "كلية الملك عبدالله الثاني للهندسة"),
            new CollegeSeed("School of Basic Sciences", "كلية العلوم الأساسية"),
            new CollegeSeed("School of Design", "كلية التصميم")
        )),
        new UniSeed("American University of Madaba", "الجامعة الأمريكية في مادبا", "PRIVATE", "Madaba", List.of(
            new CollegeSeed("Faculty of Business", "كلية الأعمال"),
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Science and Arts", "كلية العلوم والآداب"),
            new CollegeSeed("Faculty of Architecture and Design", "كلية العمارة والتصميم")
        )),
        new UniSeed("The World Islamic Sciences and Education University", "جامعة العلوم الإسلامية العالمية", "PRIVATE", "Amman", List.of(
            new CollegeSeed("Faculty of Sharia", "كلية الشريعة"),
            new CollegeSeed("Faculty of Usul al-Din", "كلية أصول الدين"),
            new CollegeSeed("Faculty of Humanities and Social Sciences", "كلية العلوم الإنسانية والاجتماعية"),
            new CollegeSeed("Faculty of Business", "كلية الأعمال")
        )),
        new UniSeed("Al-Hussein Technical University", "جامعة الحسين التقنية", "PRIVATE", "Amman", List.of(
            new CollegeSeed("School of Design and Computing", "كلية التصميم والحوسبة"),
            new CollegeSeed("School of Applied Engineering", "كلية الهندسة التطبيقية"),
            new CollegeSeed("School of Business", "كلية الأعمال")
        )),
        new UniSeed("Aqaba University of Technology", "جامعة العقبة للتكنولوجيا", "PRIVATE", "Aqaba", List.of(
            new CollegeSeed("Faculty of Engineering", "كلية الهندسة"),
            new CollegeSeed("Faculty of Business Administration", "كلية إدارة الأعمال"),
            new CollegeSeed("Faculty of Computing Sciences", "كلية العلوم الحاسوبية"),
            new CollegeSeed("Faculty of Tourism and Hospitality", "كلية السياحة والضيافة")
        )),
        new UniSeed("Ajloun National University", "جامعة عجلون الوطنية", "PRIVATE", "Ajloun", List.of(
            new CollegeSeed("Faculty of Business", "كلية الأعمال"),
            new CollegeSeed("Faculty of Arts", "كلية الآداب"),
            new CollegeSeed("Faculty of Law", "كلية الحقوق"),
            new CollegeSeed("Faculty of Information Technology", "كلية تكنولوجيا المعلومات"),
            new CollegeSeed("Faculty of Science", "كلية العلوم")
        ))
    );

    @EventListener(ApplicationReadyEvent.class)
    @Transactional
    public void seedJordanianUniversities() {
        List<University> existingUnis = universityRepository.findAll();
        int seededUnis = 0;
        int seededColleges = 0;

        for (UniSeed seed : JORDANIAN_UNIVERSITIES) {
            University uni = findMatchingUniversity(existingUnis, seed);
            if (uni == null) {
                uni = universityRepository.save(University.builder()
                        .name(seed.nameEn())
                        .nameAr(seed.nameAr())
                        .city(seed.city())
                        .type(seed.type())
                        .build());
                existingUnis.add(uni);
                seededUnis++;
            } else {
                boolean changed = false;
                if (uni.getNameAr() == null || uni.getNameAr().isBlank()) {
                    uni.setNameAr(seed.nameAr());
                    changed = true;
                }
                if (uni.getCity() == null || uni.getCity().isBlank()) {
                    uni.setCity(seed.city());
                    changed = true;
                }
                if (uni.getType() == null || uni.getType().isBlank()) {
                    uni.setType(seed.type());
                    changed = true;
                }
                if (changed) {
                    universityRepository.save(uni);
                }
            }

            List<College> existingColleges = collegeRepository.findByUniversityId(uni.getId());
            for (CollegeSeed colSeed : seed.colleges()) {
                College col = findMatchingCollege(existingColleges, colSeed);
                if (col == null) {
                    col = collegeRepository.save(College.builder()
                            .name(colSeed.nameEn())
                            .nameAr(colSeed.nameAr())
                            .university(uni)
                            .build());
                    existingColleges.add(col);
                    seededColleges++;
                } else if (col.getNameAr() == null || col.getNameAr().isBlank()) {
                    col.setNameAr(colSeed.nameAr());
                    collegeRepository.save(col);
                }
            }
        }

        if (seededUnis > 0 || seededColleges > 0) {
            log.info("JordanianUniversitiesSeeder: seeded {} universities and {} colleges", seededUnis, seededColleges);
        }
    }

    private University findMatchingUniversity(List<University> existing, UniSeed seed) {
        String enLower = seed.nameEn().toLowerCase(Locale.ROOT);
        for (University u : existing) {
            if (u.getName() != null) {
                String uName = u.getName().trim().toLowerCase(Locale.ROOT);
                if (uName.equals(enLower) || uName.equals(seed.nameAr())) {
                    return u;
                }
                if (enLower.equals("mutah university") && (uName.contains("mutah") || uName.contains("m'utah"))) {
                    return u;
                }
            }
            if (u.getNameAr() != null && u.getNameAr().trim().equals(seed.nameAr())) {
                return u;
            }
        }
        return null;
    }

    private College findMatchingCollege(List<College> existing, CollegeSeed seed) {
        for (College c : existing) {
            if (c.getName() != null && (c.getName().equalsIgnoreCase(seed.nameEn()) || c.getName().equals(seed.nameAr()))) {
                return c;
            }
            if (c.getNameAr() != null && c.getNameAr().equals(seed.nameAr())) {
                return c;
            }
        }
        return null;
    }
}
