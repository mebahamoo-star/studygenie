package com.studygenie.backend.controller.v1;

import com.studygenie.backend.dto.ApiResponse;
import com.studygenie.backend.dto.ai.ParseResponseData;
import com.studygenie.backend.exception.BadRequestException;
import com.studygenie.backend.service.ai.SyllabusService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockMultipartFile;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class SyllabusControllerTest {

    private SyllabusService syllabusService;
    private SyllabusController controller;

    @BeforeEach
    void setUp() {
        syllabusService = mock(SyllabusService.class);
        controller = new SyllabusController(syllabusService);
    }

    @Test
    void parseSyllabus_acceptsPdfPptxAndPptFiles() {
        ParseResponseData dummyData = new ParseResponseData(
                "Course", "en", List.of(), 0.9, List.of(), "pdf", 1, 100, "hash", null);
        when(syllabusService.parseAndSave(any(), any(), any(), any())).thenReturn(dummyData);

        MockMultipartFile pdf = new MockMultipartFile(
                "file", "chapter1.pdf", "application/pdf", "pdf-bytes".getBytes());
        MockMultipartFile pptx = new MockMultipartFile(
                "file",
                "chapter2.pptx",
                "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                "pptx-bytes".getBytes());
        MockMultipartFile ppt = new MockMultipartFile(
                "file", "chapter3.ppt", "application/vnd.ms-powerpoint", "ppt-bytes".getBytes());

        for (MockMultipartFile file : List.of(pdf, pptx, ppt)) {
            ResponseEntity<ApiResponse<ParseResponseData>> res =
                    controller.parseSyllabus(file, 1L, "Algorithms", "auto");
            assertEquals(200, res.getStatusCode().value());
            assertNotNull(res.getBody());
            assertTrue(res.getBody().isSuccess());
        }

        verify(syllabusService, times(3)).parseAndSave(any(), eq(1L), eq("Algorithms"), eq("auto"));
    }

    @Test
    void parseSyllabus_rejectsUnsupportedExecutableFile() {
        MockMultipartFile exe = new MockMultipartFile(
                "file", "malware.exe", "application/x-msdownload", "exe-bytes".getBytes());

        assertThrows(BadRequestException.class, () ->
                controller.parseSyllabus(exe, 1L, "Algorithms", "auto"));
        verifyNoInteractions(syllabusService);
    }
}
