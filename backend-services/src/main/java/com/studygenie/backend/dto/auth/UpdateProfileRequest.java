package com.studygenie.backend.dto.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record UpdateProfileRequest(
        @NotBlank(message = "Full name is required")
        @Size(min = 2, max = 100, message = "Full name must be between 2 and 100 characters")
        String fullName,
        @Size(max = 150, message = "College must be at most 150 characters")
        String college,
        Long collegeId,
        @Size(max = 150, message = "Department must be at most 150 characters")
        String department,
        Boolean showInCommunityLists
) {
    public UpdateProfileRequest(String fullName) {
        this(fullName, null, null, null, null);
    }

    public UpdateProfileRequest(String fullName, String college) {
        this(fullName, college, null, null, null);
    }
}
