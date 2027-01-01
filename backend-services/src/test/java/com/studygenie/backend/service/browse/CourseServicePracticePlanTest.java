package com.studygenie.backend.service.browse;

import com.studygenie.backend.dto.ai.*;
import com.studygenie.backend.entity.*;
import com.studygenie.backend.entity.enums.*;
import com.studygenie.backend.repository.*;
import com.studygenie.backend.service.ai.StudyPlanService;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockMultipartFile;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class CourseServicePracticePlanTest {

    @Test
    @SuppressWarnings("unchecked")
    void uploadEstimatesQuestionCountAndJoinChallengeForwardsPracticeFilesAndPersistsTaskMetadata() {
        CourseRepository courseRepo = mock(CourseRepository.class);
        TopicRepository topicRepo = mock(TopicRepository.class);
        StudentRepository studentRepo = mock(StudentRepository.class);
        StudyPlanRepository studyPlanRepo = mock(StudyPlanRepository.class);
        PlanTaskRepository planTaskRepo = mock(PlanTaskRepository.class);
        StudyPlanService studyPlanService = mock(StudyPlanService.class);
        PracticeFileRepository practiceFileRepo = mock(PracticeFileRepository.class);
        SyllabusRepository syllabusRepo = mock(SyllabusRepository.class);

        CourseService service = new CourseService(
                courseRepo,
                mock(CollegeRepository.class),
                mock(UniversityRepository.class),
                studentRepo,
                studyPlanRepo,
                planTaskRepo,
                studyPlanService,
                topicRepo,
                syllabusRepo,
                mock(FlashcardRepository.class),
                mock(FlashcardReviewRepository.class),
                mock(QuizQuestionRepository.class),
                mock(QuizAttemptRepository.class),
                mock(ExamRepository.class),
                mock(StudentTopicCompletionRepository.class),
                mock(SyllabusFileRepository.class),
                practiceFileRepo,
                mock(PracticeAttemptRepository.class)
        );

        Syllabus syllabus = Syllabus.builder().id(200L).build();
        Course course = Course.builder()
                .id(10L)
                .name("Algorithms")
                .status(CourseStatus.READY)
                .courseType(CourseType.THEORY)

                .build();
        Topic topic = Topic.builder()
                .id(101L)

                .chapterTitle("Graph Traversal")
                .orderIndex(1)
                .estimatedHours(1.5)
                .importance(4)
                .build();
        Student student = Student.builder()
                .id(7L)
                .fullName("Test Student")
                .email("student@test.edu")
                .build();

        when(courseRepo.findById(10L)).thenReturn(Optional.of(course));
        when(syllabusRepo.findByCourseId(10L)).thenReturn(Optional.of(syllabus));
        when(practiceFileRepo.save(any(PracticeFile.class))).thenAnswer(inv -> {
            PracticeFile pf = inv.getArgument(0);
            pf.setId(55L);
            return pf;
        });

        byte[] samplePdf = "Q1. Define BFS\nQ2. Define DFS\nQ3. Topological Sort\nQ4. Shortest Path\nQ5. MST"
                .getBytes(StandardCharsets.UTF_8);
        MockMultipartFile multipart = new MockMultipartFile(
                "file", "midterm-algo.pdf", "application/pdf", samplePdf
        );
        CourseService.PracticeFileDto uploaded = service.uploadPracticeFile(
                10L, 7L, multipart, "Midterm 2024", "PAST_EXAM", List.of(101L), null
        );
        assertEquals(5, uploaded.questionCount());

        PracticeFile storedPf = PracticeFile.builder()
                .id(55L)
                .courseId(10L)
                .studentId(7L)
                .title("Midterm 2024")
                .fileType("PAST_EXAM")
                .fileName("midterm-algo.pdf")
                .content(samplePdf)
                .linkedTopicIdsJson("[101]")
                .questionCount(5)
                .uploadedAt(LocalDateTime.now())
                .build();

        when(studentRepo.findById(7L)).thenReturn(Optional.of(student));
        when(topicRepo.findBySyllabusId(200L)).thenReturn(List.of(topic));
        when(topicRepo.findById(101L)).thenReturn(Optional.of(topic));
        when(practiceFileRepo.findByCourseIdOrderByUploadedAtDesc(10L)).thenReturn(List.of(storedPf));
        when(studyPlanRepo.findByStudentIdAndCourseIdAndExamTypeIgnoreCase(7L, 10L, "FINAL"))
                .thenReturn(Optional.empty());
        when(studyPlanRepo.save(any(StudyPlan.class))).thenAnswer(inv -> {
            StudyPlan sp = inv.getArgument(0);
            sp.setId(300L);
            when(studyPlanRepo.findByStudentIdAndCourseIdAndExamTypeIgnoreCase(7L, 10L, "FINAL"))
                    .thenReturn(Optional.of(sp));
            return sp;
        });
        when(planTaskRepo.saveAll(anyList())).thenAnswer(inv -> {
            List<PlanTask> list = inv.getArgument(0);
            long idSeq = 1L;
            for (PlanTask pt : list) {
                pt.setId(idSeq++);
            }
            return list;
        });

        LocalDate today = LocalDate.now();
        Task returnedTask = new Task(
                null,
                today.plusDays(1),
                "101",
                "Graph Traversal",
                "PRACTICE_SET",
                25,
                "Past-Exam Questions (midterm-algo.pdf, Q1-Q5): Graph Traversal",
                List.of(),
                false,
                null,
                false,
                null,
                55L,
                "midterm-algo.pdf",
                1,
                5
        );
        when(studyPlanService.generatePlan(any(GeneratePlanRequest.class), eq(10L), eq("Algorithms")))
                .thenReturn(new PlanResponseData(
                        List.of(returnedTask),
                        List.of(),
                        new PlanSummary("NORMAL", 3, 360, 25, 1, 0, true, List.of())
                ));

        service.joinChallenge(
                10L, 7L, today.plusDays(5), 2.0, "NORMAL",
                List.of(101L), List.of(), null, "FINAL", false
        );

        ArgumentCaptor<GeneratePlanRequest> reqCaptor = ArgumentCaptor.forClass(GeneratePlanRequest.class);
        verify(studyPlanService).generatePlan(reqCaptor.capture(), eq(10L), eq("Algorithms"));
        GeneratePlanRequest sentReq = reqCaptor.getValue();
        assertEquals("THEORY", sentReq.getCourseType());
        assertEquals(1, sentReq.getPracticeFiles().size());
        assertEquals("midterm-algo.pdf", sentReq.getPracticeFiles().get(0).getFileName());
        assertEquals(5, sentReq.getPracticeFiles().get(0).getQuestionCount());
        assertEquals(List.of("101"), sentReq.getPracticeFiles().get(0).getLinkedTopicIds());

        ArgumentCaptor<List<PlanTask>> savedCaptor = ArgumentCaptor.forClass(List.class);
        verify(planTaskRepo).saveAll(savedCaptor.capture());
        PlanTask saved = savedCaptor.getValue().get(0);
        assertEquals(55L, saved.getPracticeFileId());
        assertEquals("midterm-algo.pdf", saved.getPracticeFileName());
        assertEquals(1, saved.getQuestionStart());
        assertEquals(5, saved.getQuestionEnd());
    }

    @Test
    void allowsExamTodayTomorrowAndTwoDaysInAsiaAmmanAndNeverFailsWhenAutoDailyExceedsMax() {
        CourseRepository courseRepo = mock(CourseRepository.class);
        TopicRepository topicRepo = mock(TopicRepository.class);
        StudentRepository studentRepo = mock(StudentRepository.class);
        StudyPlanRepository studyPlanRepo = mock(StudyPlanRepository.class);
        PlanTaskRepository planTaskRepo = mock(PlanTaskRepository.class);
        StudyPlanService studyPlanService = mock(StudyPlanService.class);
        PracticeFileRepository practiceFileRepo = mock(PracticeFileRepository.class);
        SyllabusRepository syllabusRepo = mock(SyllabusRepository.class);

        CourseService service = new CourseService(
                courseRepo,
                mock(CollegeRepository.class),
                mock(UniversityRepository.class),
                studentRepo,
                studyPlanRepo,
                planTaskRepo,
                studyPlanService,
                topicRepo,
                syllabusRepo,
                mock(FlashcardRepository.class),
                mock(FlashcardReviewRepository.class),
                mock(QuizQuestionRepository.class),
                mock(QuizAttemptRepository.class),
                mock(ExamRepository.class),
                mock(StudentTopicCompletionRepository.class),
                mock(SyllabusFileRepository.class),
                practiceFileRepo,
                mock(PracticeAttemptRepository.class)
        );

        Syllabus syllabus = Syllabus.builder().id(201L).build();
        Course course = Course.builder()
                .id(11L)
                .name("Calculus")
                .status(CourseStatus.READY)
                .courseType(CourseType.PROBLEM_SOLVING)

                .build();
        Topic heavyTopic = Topic.builder()
                .id(102L)

                .chapterTitle("Integration")
                .orderIndex(1)
                .estimatedHours(20.0)
                .importance(5)
                .build();
        Student student = Student.builder().id(8L).fullName("Amman Student").email("a@test.edu").build();

        when(courseRepo.findById(11L)).thenReturn(Optional.of(course));
        when(syllabusRepo.findByCourseId(11L)).thenReturn(Optional.of(syllabus));
        when(studentRepo.findById(8L)).thenReturn(Optional.of(student));
        when(topicRepo.findBySyllabusId(201L)).thenReturn(List.of(heavyTopic));
        when(topicRepo.findById(102L)).thenReturn(Optional.of(heavyTopic));
        when(practiceFileRepo.findByCourseIdOrderByUploadedAtDesc(11L)).thenReturn(List.of());
        when(studyPlanRepo.findByStudentIdAndCourseIdAndExamTypeIgnoreCase(8L, 11L, "FINAL"))
                .thenReturn(Optional.empty());
        when(studyPlanRepo.save(any(StudyPlan.class))).thenAnswer(inv -> {
            StudyPlan sp = inv.getArgument(0);
            sp.setId(301L);
            when(studyPlanRepo.findByStudentIdAndCourseIdAndExamTypeIgnoreCase(8L, 11L, "FINAL"))
                    .thenReturn(Optional.of(sp));
            return sp;
        });
        when(planTaskRepo.saveAll(anyList())).thenAnswer(inv -> inv.getArgument(0));
        when(studyPlanService.generatePlan(any(GeneratePlanRequest.class), eq(11L), eq("Calculus")))
                .thenAnswer(inv -> {
                    GeneratePlanRequest req = inv.getArgument(0);
                    return new PlanResponseData(
                            List.of(new Task(req.getStartDate(), "102", "Integration", "STUDY", 60, "Study", List.of())),
                            List.of(),
                            new PlanSummary("NORMAL", 1, 480, 60, 1, 0, true, List.of())
                    );
                });

        java.time.ZoneId amman = java.time.ZoneId.of("Asia/Amman");
        LocalDate ammanNearMidnight = java.time.ZonedDateTime.of(2026, 12, 5, 23, 55, 0, 0, amman).toLocalDate();

        // Past date must be blocked
        assertThrows(com.studygenie.backend.exception.BadRequestException.class, () ->
                service.joinChallenge(
                        11L, 8L, ammanNearMidnight.minusDays(1), 2.0, "NORMAL",
                        List.of(102L), List.of(4), null, "FINAL", true, ammanNearMidnight
                )
        );

        // Today, tomorrow, and 2 days away must all succeed with bufferDays=0 and dailyHours <= 8.0
        for (int offset : new int[]{0, 1, 2}) {
            when(studyPlanRepo.findByStudentIdAndCourseIdAndExamTypeIgnoreCase(8L, 11L, "FINAL"))
                    .thenReturn(Optional.empty());
            LocalDate targetExam = ammanNearMidnight.plusDays(offset);
            service.joinChallenge(
                    11L, 8L, targetExam, null, "NORMAL",
                    List.of(102L), List.of(4, 5), null, "FINAL", true, ammanNearMidnight
            );
        }

        ArgumentCaptor<GeneratePlanRequest> captor = ArgumentCaptor.forClass(GeneratePlanRequest.class);
        verify(studyPlanService, times(3)).generatePlan(captor.capture(), eq(11L), eq("Calculus"));
        for (GeneratePlanRequest req : captor.getAllValues()) {
            assertEquals(ammanNearMidnight, req.getStartDate());
            assertEquals(0, req.getBufferDaysBeforeExam());
            assertTrue(req.getDailyHours() >= 0.25 && req.getDailyHours() <= 8.0);
        }
    }
}
