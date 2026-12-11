package com.studygenie.backend.controller.v1;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.studygenie.backend.adapter.inmemory.InMemoryGamificationStore;
import com.studygenie.backend.dto.ApiResponse;
import com.studygenie.backend.dto.auth.PublicUserProfileResponse;
import com.studygenie.backend.dto.auth.UpdateProfileRequest;
import com.studygenie.backend.dto.auth.UserSummary;
import com.studygenie.backend.dto.gamification.Badge;
import com.studygenie.backend.dto.gamification.GamificationProfile;
import com.studygenie.backend.entity.enums.AccountStatus;
import com.studygenie.backend.entity.enums.Role;
import com.studygenie.backend.exception.ResourceNotFoundException;
import com.studygenie.backend.security.AuthenticatedUser;
import com.studygenie.backend.service.auth.AuthService;
import com.studygenie.backend.service.auth.AvatarStorageService;
import com.studygenie.backend.service.auth.UserAccount;
import com.studygenie.backend.service.auth.inmemory.InMemoryUserAccountStore;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class PublicUserProfileTest {

    @Test
    void publicProfileReturnsOnlyPublicFieldsAndRequiresAuth() throws Exception {
        Clock clock = Clock.fixed(Instant.parse("2026-12-10T10:00:00Z"), ZoneOffset.UTC);
        InMemoryUserAccountStore userStore = new InMemoryUserAccountStore(clock);
        InMemoryGamificationStore gamificationStore = new InMemoryGamificationStore();

        UserAccount alice = userStore.create("Alice Scholar", "alice@secret-uni.edu", "$2a$10$secretHash");
        userStore.updateCollege(alice.id(), "Faculty of Engineering");
        UserAccount bob = userStore.create("Bob Peer", "bob@secret-uni.edu", "$2a$10$secretHash2");

        gamificationStore.update(alice.id(), p -> new GamificationProfile(
                alice.id(),
                "Alice Scholar",
                450,
                3,
                5,
                7,
                null,
                List.of(new Badge("streak_7", "7-Day Streak", "Studied 7 days", Instant.now(clock))),
                null,
                Set.of()
        ));
        gamificationStore.update(bob.id(), p -> new GamificationProfile(
                bob.id(), "Bob Peer", 900, 5, 10, 10, null, List.of(), null, Set.of()
        ));

        UserProfileController controller = new UserProfileController(
                null,
                null,
                userStore,
                gamificationStore,
                null
        );

        // Unauthenticated caller -> 401
        ResponseEntity<ApiResponse<PublicUserProfileResponse>> unauth = controller.getPublicProfile(null, alice.id());
        assertEquals(HttpStatus.UNAUTHORIZED, unauth.getStatusCode());

        // Authenticated caller -> 200 with strictly public fields
        AuthenticatedUser caller = new AuthenticatedUser(bob.id(), "bob@secret-uni.edu", Role.STUDENT);
        ResponseEntity<ApiResponse<PublicUserProfileResponse>> ok = controller.getPublicProfile(caller, alice.id());
        assertEquals(HttpStatus.OK, ok.getStatusCode());
        assertNotNull(ok.getBody());
        PublicUserProfileResponse data = ok.getBody().getData();
        assertNotNull(data);
        assertEquals(alice.id(), data.id());
        assertEquals("Alice Scholar", data.displayName());
        assertEquals("Faculty of Engineering", data.college());
        assertEquals(3, data.level());
        assertEquals(450, data.totalXp());
        assertEquals(2, data.leaderboardRank());
        assertEquals(5, data.dayStreak());
        assertEquals(1, data.badgeCount());
        assertEquals(1, data.badges().size());
        assertEquals("streak_7", data.badges().get(0).id());

        // Verify serialized JSON never contains private fields like email or password
        String json = new ObjectMapper().findAndRegisterModules().writeValueAsString(data);
        assertFalse(json.contains("alice@secret-uni.edu"));
        assertFalse(json.contains("secretHash"));
        assertFalse(json.contains("email"));
        assertFalse(json.contains("password"));

        // Non-existent user -> 404
        assertThrows(ResourceNotFoundException.class, () -> controller.getPublicProfile(caller, 99999L));

        // Suspended user -> 404
        userStore.updateStatus(alice.id(), AccountStatus.SUSPENDED);
        assertThrows(ResourceNotFoundException.class, () -> controller.getPublicProfile(caller, alice.id()));
    }
}
