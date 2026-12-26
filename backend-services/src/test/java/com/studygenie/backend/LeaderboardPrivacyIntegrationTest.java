package com.studygenie.backend;

import com.studygenie.backend.dto.gamification.GamificationProfile;
import com.studygenie.backend.dto.gamification.LeaderboardEntry;
import com.studygenie.backend.entity.Student;
import com.studygenie.backend.entity.enums.Role;
import com.studygenie.backend.repository.StudentRepository;
import com.studygenie.backend.service.port.GamificationStore;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("test")
public class LeaderboardPrivacyIntegrationTest {

    @Autowired private StudentRepository studentRepository;
    @Autowired private GamificationStore gamificationStore;
    @Autowired private PasswordEncoder passwordEncoder;

    @Test
    void hiddenUserExcludedFromTop10AndRanksWhileKeepingOwnStats() {
        String suffix = String.valueOf(System.nanoTime());
        int baseXp = 1_000_000;

        Student hiddenTop = studentRepository.save(Student.builder()
                .fullName("Hidden Top")
                .email("hidden-top-" + suffix + "@test.edu")
                .password(passwordEncoder.encode("Pass1234!"))
                .role(Role.STUDENT)
                .geniePoints(baseXp + 500)
                .showInCommunityLists(false)
                .build());
        Student visibleFirst = studentRepository.save(Student.builder()
                .fullName("Visible First")
                .email("visible-first-" + suffix + "@test.edu")
                .password(passwordEncoder.encode("Pass1234!"))
                .role(Role.STUDENT)
                .geniePoints(baseXp + 300)
                .showInCommunityLists(true)
                .build());
        Student visibleSecond = studentRepository.save(Student.builder()
                .fullName("Visible Second")
                .email("visible-second-" + suffix + "@test.edu")
                .password(passwordEncoder.encode("Pass1234!"))
                .role(Role.STUDENT)
                .geniePoints(baseXp + 100)
                .showInCommunityLists(true)
                .build());

        List<LeaderboardEntry> top10 = gamificationStore.getTop10();
        assertThat(top10).extracting(LeaderboardEntry::userId)
                .doesNotContain(hiddenTop.getId())
                .containsSubsequence(visibleFirst.getId(), visibleSecond.getId());

        // Hidden user is unranked (0), visible users are ranked consistently without counting hiddenTop
        assertThat(gamificationStore.getLeaderboardRank(hiddenTop.getId())).isEqualTo(0);
        assertThat(gamificationStore.getLeaderboardRank(visibleFirst.getId())).isEqualTo(1);
        assertThat(gamificationStore.getLeaderboardRank(visibleSecond.getId())).isEqualTo(2);

        // Hidden user still sees their own gamification stats
        GamificationProfile ownProfile = gamificationStore.getProfile(hiddenTop.getId());
        assertThat(ownProfile.currentXp()).isEqualTo(baseXp + 500);
        assertThat(ownProfile.displayName()).isEqualTo("Hidden Top");
    }
}
