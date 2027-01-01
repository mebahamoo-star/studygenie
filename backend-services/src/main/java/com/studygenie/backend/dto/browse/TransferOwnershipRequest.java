package com.studygenie.backend.dto.browse;

import jakarta.validation.constraints.NotNull;

public record TransferOwnershipRequest(@NotNull Long newOwnerId) {}
