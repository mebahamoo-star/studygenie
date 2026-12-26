package com.studygenie.backend.dto.feedback;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ExamCheckinRequest {
    private String difficulty; // EASY | MEDIUM | HARD
    private List<Long> hardTopicIds;
    private List<Long> testedTopicIds;
}
