package com.studygenie.backend.client;

import com.studygenie.backend.dto.ai.CheatSheetAiResponseData;
import com.studygenie.backend.dto.ai.ExtractMaterialTextAiResponse;
import com.studygenie.backend.dto.ai.GenerateCheatSheetsAiRequest;
import com.studygenie.backend.dto.ai.GeneratePlanRequest;
import com.studygenie.backend.dto.ai.GenerateStudyKitRequest;
import com.studygenie.backend.dto.ai.GenieChatAiRequest;
import com.studygenie.backend.dto.ai.GenieChatAiResponseData;
import com.studygenie.backend.dto.ai.ParseResponseData;
import com.studygenie.backend.dto.ai.PlanResponseData;
import com.studygenie.backend.dto.ai.StudyKitResponseData;
import org.springframework.web.multipart.MultipartFile;

public interface AiEngineClient {
    ParseResponseData parseSyllabus(MultipartFile file, String courseName, String languageHint, Long userId, Long courseId);

    StudyKitResponseData generateStudyKit(GenerateStudyKitRequest request, Long userId, Long courseId);

    PlanResponseData generatePlan(GeneratePlanRequest request);

    CheatSheetAiResponseData generateCheatSheets(GenerateCheatSheetsAiRequest request, Long userId, Long courseId);

    GenieChatAiResponseData askGenie(GenieChatAiRequest request, Long userId, Long courseId);

    ExtractMaterialTextAiResponse extractMaterialText(byte[] fileBytes, String fileName, Long userId, Long courseId);
}
