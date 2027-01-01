package com.studygenie.backend;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.CourseStatus;
import com.studygenie.backend.repository.*;
import com.studygenie.backend.security.JwtService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.time.LocalDate;
import java.util.List;

import static org.hamcrest.Matchers.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "jwt.secret=this-is-a-very-long-dummy-jwt-secret-for-testing-purposes-12345",
        "internal.service-token=dummy-token",
        "spring.datasource.url=jdbc:h2:mem:examcrudtestdb;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver"
})
@ActiveProfiles("test")
public class ExamCrudIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private JwtService jwtService;
    @Autowired private UniversityRepository universityRepository;
    @Autowired private CollegeRepository collegeRepository;
    @Autowired private CourseRepository courseRepository;
    @Autowired private StudentRepository studentRepository;
    @Autowired private ExamRepository examRepository;

    private University uni;
    private College college;
    private Course course;
    private Student owner;
    private Student otherStudent;
    private Student noUniStudent;
    private String ownerToken;
    private String otherToken;
    private String noUniToken;

    @BeforeEach
    void setup() {
        examRepository.deleteAll();
        studentRepository.deleteAll();
        courseRepository.deleteAll();
        collegeRepository.deleteAll();
        universityRepository.deleteAll();

        uni = universityRepository.save(University.builder().name("Exam Uni").build());
        college = collegeRepository.save(College.builder().name("CS College").university(uni).build());
        course = courseRepository.save(Course.builder()
                .name("Operating Systems")
                .college(college)
                .status(CourseStatus.READY)
                .build());

        owner = studentRepository.save(Student.builder()
                .fullName("Owner Student")
                .email("owner@examuni.edu")
                .password("hashed")
                .university(uni)
                .college("CS College")
                .build());
        otherStudent = studentRepository.save(Student.builder()
                .fullName("Other Student")
                .email("other@examuni.edu")
                .password("hashed")
                .university(uni)
                .college("CS College")
                .build());
        noUniStudent = studentRepository.save(Student.builder()
                .fullName("No Uni Student")
                .email("nouni@examuni.edu")
                .password("hashed")
                .build());

        ownerToken = jwtService.generateAccessToken(owner.getId(), owner.getEmail());
        otherToken = jwtService.generateAccessToken(otherStudent.getId(), otherStudent.getEmail());
        noUniToken = jwtService.generateAccessToken(noUniStudent.getId(), noUniStudent.getEmail());
    }

    @Test
    void midtermAndFinalCoexistAndUpdatingFinalDoesNotTouchMidterm() throws Exception {
        LocalDate midtermDate = LocalDate.now().plusDays(10);
        LocalDate finalDate1 = LocalDate.now().plusDays(30);
        LocalDate finalDate2 = LocalDate.now().plusDays(35);

        // 1. Create Midterm
        MvcResult midRes = mockMvc.perform(post("/api/v1/exams")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "course": "Operating Systems",
                                  "courseId": %d,
                                  "type": "Midterm",
                                  "date": "%s",
                                  "professor": "Dr. Smith"
                                }
                                """.formatted(course.getId(), midtermDate)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.type").value("Midterm"))
                .andReturn();
        long midtermId = objectMapper.readTree(midRes.getResponse().getContentAsString()).path("data").path("id").asLong();

        // 2. Create Final for the same course -> Midterm MUST NOT be overwritten
        MvcResult finRes = mockMvc.perform(post("/api/v1/exams")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "course": "Operating Systems",
                                  "courseId": %d,
                                  "type": "Final",
                                  "date": "%s",
                                  "professor": "Dr. Smith"
                                }
                                """.formatted(course.getId(), finalDate1)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.type").value("Final"))
                .andReturn();
        long finalId = objectMapper.readTree(finRes.getResponse().getContentAsString()).path("data").path("id").asLong();
        assertNotEquals(midtermId, finalId);

        // 3. Update Final -> updates Final in place, Midterm untouched
        mockMvc.perform(post("/api/v1/exams")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "course": "Operating Systems",
                                  "courseId": %d,
                                  "type": "Final",
                                  "date": "%s"
                                }
                                """.formatted(course.getId(), finalDate2)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(finalId))
                .andExpect(jsonPath("$.data.date").value(finalDate2.toString()));

        mockMvc.perform(get("/api/v1/exams")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(2)))
                .andExpect(jsonPath("$.data[*].type", containsInAnyOrder("Midterm", "Final")))
                .andExpect(jsonPath("$.data[?(@.type=='Midterm')].date", contains(midtermDate.toString())))
                .andExpect(jsonPath("$.data[?(@.type=='Final')].date", contains(finalDate2.toString())));
    }

    @Test
    void ownershipEnforcedOnModifyAndDelete() throws Exception {
        LocalDate examDate = LocalDate.now().plusDays(14);
        MvcResult res = mockMvc.perform(post("/api/v1/exams")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "course": "Operating Systems",
                                  "courseId": %d,
                                  "type": "Midterm",
                                  "date": "%s"
                                }
                                """.formatted(course.getId(), examDate)))
                .andExpect(status().isOk())
                .andReturn();
        long ownerExamId = objectMapper.readTree(res.getResponse().getContentAsString()).path("data").path("id").asLong();

        // Another student cannot delete owner's exam -> 403 Forbidden
        mockMvc.perform(delete("/api/v1/exams/{id}", ownerExamId)
                        .header("Authorization", "Bearer " + otherToken))
                .andExpect(status().isForbidden());
        assertTrue(examRepository.findById(ownerExamId).isPresent());

        // Another student posting the same (course, type) creates their own exam, never modifying owner's exam
        LocalDate otherDate = LocalDate.now().plusDays(20);
        MvcResult otherRes = mockMvc.perform(post("/api/v1/exams")
                        .header("Authorization", "Bearer " + otherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "course": "Operating Systems",
                                  "courseId": %d,
                                  "type": "Midterm",
                                  "date": "%s"
                                }
                                """.formatted(course.getId(), otherDate)))
                .andExpect(status().isOk())
                .andReturn();
        long otherExamId = objectMapper.readTree(otherRes.getResponse().getContentAsString()).path("data").path("id").asLong();
        assertNotEquals(ownerExamId, otherExamId);
        assertEquals(examDate, examRepository.findById(ownerExamId).orElseThrow().getDate());
    }

    @Test
    void ensureCourseEnrolledFailsClearlyWhenNoValidCourseOrCollegeExists() throws Exception {
        LocalDate examDate = LocalDate.now().plusDays(12);
        // Even though `college` exists in the DB, `noUniStudent` has no university/college and course does not exist:
        // must fail with 400 instead of linking to the first College in the DB.
        mockMvc.perform(post("/api/v1/exams")
                        .header("Authorization", "Bearer " + noUniToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "course": "Brand New Unlinked Course",
                                  "type": "Midterm",
                                  "date": "%s"
                                }
                                """.formatted(examDate)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message", containsString("No valid course or college found")));

        assertTrue(courseRepository.findFirstByNameIgnoreCase("Brand New Unlinked Course").isEmpty());
    }

    @Test
    void ensureCourseEnrolledFailsWhenStudentCollegeDoesNotMatchAnyCollegeInUniversity() throws Exception {
        Student mismatchedCollegeStudent = studentRepository.save(Student.builder()
                .fullName("Mismatched College Student")
                .email("mismatch@examuni.edu")
                .password("hashed")
                .university(uni)
                .college("Nonexistent Faculty")
                .build());
        String token = jwtService.generateAccessToken(
                mismatchedCollegeStudent.getId(), mismatchedCollegeStudent.getEmail(), mismatchedCollegeStudent.getRole());

        mockMvc.perform(post("/api/v1/exams")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "course": "Graduation Project",
                                  "type": "Mid",
                                  "date": "%s"
                                }
                                """.formatted(LocalDate.now().plusDays(5))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message", containsString("No valid college matching")));

        assertTrue(courseRepository.findFirstByNameIgnoreCase("Graduation Project").isEmpty());
    }
}
