package com.studygenie.backend.service.cheatsheet;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.client.AiEngineClient;
import com.studygenie.backend.dto.ai.CheatSheetAiResponseData;
import com.studygenie.backend.dto.ai.GenerateCheatSheetsAiRequest;
import com.studygenie.backend.entity.CheatSheet;
import com.studygenie.backend.entity.CheatSheetGenerationLog;
import com.studygenie.backend.entity.Course;
import com.studygenie.backend.entity.Syllabus;
import com.studygenie.backend.entity.Topic;
import com.studygenie.backend.entity.enums.CourseType;
import com.studygenie.backend.exception.TooManyRequestsException;
import com.studygenie.backend.repository.CheatSheetGenerationLogRepository;
import com.studygenie.backend.repository.CheatSheetRepository;
import com.studygenie.backend.repository.CourseRepository;
import com.studygenie.backend.repository.SyllabusRepository;
import com.studygenie.backend.repository.TopicRepository;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class CheatSheetServiceTest {

    @Test
    void generateUsesStoredTopicsCachesByContentHashEnforcesDailyLimitAndSupportsEditPinRegenerateDelete() {
        CourseRepository courseRepo = mock(CourseRepository.class);
        SyllabusRepository syllabusRepo = mock(SyllabusRepository.class);
        TopicRepository topicRepo = mock(TopicRepository.class);
        CheatSheetRepository sheetRepo = mock(CheatSheetRepository.class);
        CheatSheetGenerationLogRepository logRepo = mock(CheatSheetGenerationLogRepository.class);
        AiEngineClient aiClient = mock(AiEngineClient.class);

        CheatSheetService service = new CheatSheetService(
                courseRepo,
                topicRepo,
                sheetRepo,
                logRepo,
                aiClient,
                new ObjectMapper(),
                2,
                syllabusRepo
        );

        Syllabus syllabus = Syllabus.builder().id(50L).build();
        Course course = Course.builder()
                .id(10L)
                .name("Physics")
                .courseType(CourseType.PROBLEM_SOLVING)

                .build();
        Topic topic1 = Topic.builder()
                .id(101L)

                .chapterTitle("Newton Laws")
                .orderIndex(1)
                .estimatedHours(1.0)
                .contentExcerpt("F = ma applies to constant mass.")
                .reviewDataJson("{\"keyPoints\":[\"Sum forces first\"],\"keyTerms\":[{\"term\":\"Force\",\"definition\":\"ma\"}]}")
                .build();

        when(courseRepo.findById(10L)).thenReturn(Optional.of(course));
        when(syllabusRepo.findByCourseId(10L)).thenReturn(Optional.of(syllabus));
        when(topicRepo.findBySyllabusId(50L)).thenReturn(List.of(topic1));

        List<CheatSheet> savedStore = new ArrayList<>();
        when(sheetRepo.findByCourseIdAndStudentIdAndContentHash(eq(10L), eq(7L), anyString()))
                .thenAnswer(inv -> {
                    String h = inv.getArgument(2);
                    return savedStore.stream().filter(s -> h.equals(s.getContentHash())).toList();
                });
        when(sheetRepo.save(any(CheatSheet.class))).thenAnswer(inv -> {
            CheatSheet cs = inv.getArgument(0);
            if (cs.getId() == null) cs.setId((long) (savedStore.size() + 1));
            savedStore.removeIf(x -> x.getId().equals(cs.getId()));
            savedStore.add(cs);
            return cs;
        });
        when(sheetRepo.findByIdAndCourseIdAndStudentId(anyLong(), eq(10L), eq(7L)))
                .thenAnswer(inv -> {
                    Long id = inv.getArgument(0);
                    return savedStore.stream().filter(s -> s.getId().equals(id)).findFirst();
                });

        when(logRepo.countByStudentIdAndGeneratedDate(eq(7L), any(LocalDate.class))).thenReturn(0L);
        when(aiClient.generateCheatSheets(any(GenerateCheatSheetsAiRequest.class), eq(7L), eq(10L)))
                .thenReturn(new CheatSheetAiResponseData(
                        List.of(
                                new CheatSheetAiResponseData.TableItem(
                                        "FORMULAS",
                                        "Newton Formulas",
                                        List.of("Formula", "When to Use", "Example", "Common Mistake"),
                                        List.of(new CheatSheetAiResponseData.RowItem(
                                                List.of("$F = ma$", "Constant mass", "$F=10\\text{N}$", "Sign error"),
                                                "101"
                                        )),
                                        List.of("101")
                                ),
                                new CheatSheetAiResponseData.TableItem(
                                        "STEPS",
                                        "Force Steps",
                                        List.of("Step", "Action", "Check"),
                                        List.of(new CheatSheetAiResponseData.RowItem(
                                                List.of("1", "Draw free-body diagram", "All forces shown"),
                                                "999"
                                        )),
                                        List.of("999")
                                )
                        ),
                        new CheatSheetAiResponseData.ResponseMeta("claude-haiku-4-5-20251001", "cheat-sheets-v1", 25L)
                ));

        // 1. Generate using stored topics -> calls AI once and saves 2 sheets (clamping unknown row topic ID 999 -> 101)
        CheatSheetService.CheatSheetListDto first = service.generate(
                10L, 7L,
                new CheatSheetService.GenerateRequest("chap-1", 1, "Chapter 1", List.of(101L), null, "en", false)
        );
        assertFalse(first.cached());
        assertEquals(2, first.sheets().size());
        assertEquals(101L, first.sheets().get(1).rows().get(0).sourceTopicId());
        verify(aiClient, times(1)).generateCheatSheets(any(), eq(7L), eq(10L));
        verify(logRepo, times(1)).save(any(CheatSheetGenerationLog.class));

        ArgumentCaptor<GenerateCheatSheetsAiRequest> reqCaptor = ArgumentCaptor.forClass(GenerateCheatSheetsAiRequest.class);
        verify(aiClient).generateCheatSheets(reqCaptor.capture(), eq(7L), eq(10L));
        assertEquals(List.of("FORMULAS", "STEPS"), reqCaptor.getValue().getTableTypes());
        assertEquals("F = ma applies to constant mass.", reqCaptor.getValue().getTopics().get(0).getContentExcerpt());

        // 2. Cache hit for same stored topic content hash -> 0 extra AI calls, 0 extra log entries
        CheatSheetService.CheatSheetListDto cachedRes = service.generate(
                10L, 7L,
                new CheatSheetService.GenerateRequest("chap-1", 1, "Chapter 1", List.of(101L), List.of("FORMULAS", "STEPS"), "en", false)
        );
        assertTrue(cachedRes.cached());
        assertEquals(2, cachedRes.sheets().size());
        verify(aiClient, times(1)).generateCheatSheets(any(), eq(7L), eq(10L));
        verify(logRepo, times(1)).save(any());

        // 3. Edit cell, pin, and save Test-me self rating
        Long sheetId = first.sheets().get(0).id();
        CheatSheetService.CheatSheetDto updated = service.update(
                10L, sheetId, 7L,
                new CheatSheetService.UpdateRequest(
                        "Edited Formulas",
                        true,
                        null,
                        List.of(new CheatSheetService.CheatSheetRowDto(List.of("$F = ma$", "Edited use", "Ex", "Err"), 101L, "Newton Laws")),
                        Map.of("0", "GOT_IT")
                )
        );
        assertTrue(updated.pinned());
        assertEquals("Edited Formulas", updated.title());
        assertEquals("GOT_IT", updated.selfTestResults().get("0"));

        // 4. Regenerate single sheet
        CheatSheetService.CheatSheetDto regen = service.regenerateOne(10L, sheetId, 7L);
        assertNotNull(regen);
        verify(aiClient, times(2)).generateCheatSheets(any(), eq(7L), eq(10L));

        // 5. Daily generation limit enforced -> throws TooManyRequestsException
        when(logRepo.countByStudentIdAndGeneratedDate(eq(7L), any(LocalDate.class))).thenReturn(2L);
        assertThrows(TooManyRequestsException.class, () ->
                service.generate(
                        10L, 7L,
                        new CheatSheetService.GenerateRequest("chap-1", 1, "Chapter 1", List.of(101L), List.of("TERMS"), "en", true)
                )
        );

        // 6. Delete
        service.delete(10L, sheetId, 7L);
        verify(sheetRepo).delete(any(CheatSheet.class));
    }
}
