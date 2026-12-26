import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nextProvider } from "react-i18next";
import { AppProvider } from "@/lib/app-state";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { AvailabilityGrid } from "@/features/settings/components/AvailabilityGrid";
import settingsI18n, { setSettingsLanguage } from "@/features/settings/i18n";
import {
  DEFAULT_USER_SETTINGS,
  type AvailabilityBlock,
  type EnrolledCourseItem,
  type UserSettingsPayload,
} from "@/features/settings/constants/settingsConstants";
import {
  POMODORO_SETTINGS_STORAGE_KEY,
  readPomodoroSettings,
} from "@/features/settings/hooks/usePomodoroSettings";
import { settingsApi } from "@/features/settings/api/settingsApi";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>(
    "@tanstack/react-router"
  );
  return {
    ...actual,
    useNavigate: () => vi.fn(),
    Link: ({ children, to, ...props }: any) => (
      <a href={typeof to === "string" ? to : "#"} {...props}>
        {children}
      </a>
    ),
  };
});

vi.mock("@/features/settings/api/settingsApi", () => ({
  USE_MOCK_API: false,
  settingsApi: {
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
    updateAvailability: vi.fn(),
    updateProfile: vi.fn(),
    uploadAvatar: vi.fn(),
    removeAvatar: vi.fn(),
    changePassword: vi.fn(),
    logoutAllDevices: vi.fn(),
    getCourses: vi.fn(),
    updateCourse: vi.fn(),
    leaveCourse: vi.fn(),
    exportData: vi.fn(),
    deleteAccount: vi.fn(),
  },
}));

const mockedApi = vi.mocked(settingsApi);

function makeSettings(
  overrides: Partial<UserSettingsPayload> = {}
): UserSettingsPayload {
  return {
    ...DEFAULT_USER_SETTINGS,
    hasSavedSettings: true,
    hasSavedAvailability: true,
    profile: {
      displayName: "Dana Student",
      email: "dana@example.edu",
      avatarUrl: null,
      universityId: "1",
      collegeId: "2",
    },
    pomodoro: {
      focusMinutes: 25,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
      sessionsBeforeLongBreak: 4,
      autoStartBreaks: false,
      autoStartNextFocus: false,
      soundEnabled: true,
      soundVolume: 70,
    },
    availability: [
      { dayOfWeek: "MONDAY", startTime: "08:00", endTime: "10:00" },
      { dayOfWeek: "TUESDAY", startTime: "09:00", endTime: "11:00" },
    ],
    privacy: {
      ...DEFAULT_USER_SETTINGS.privacy,
      showOnLeaderboards: true,
    },
    languageRegion: {
      language: "en",
      timezone: "Asia/Amman",
      timeFormat: "12h",
      firstDayOfWeek: "SUNDAY",
    },
    ...overrides,
  };
}

const SAMPLE_COURSES: EnrolledCourseItem[] = [
  {
    id: "course-1",
    name: "Algorithms",
    code: "CS301",
    examDate: "2026-06-15",
    progressPercent: 40,
    participantsCount: 12,
  },
];

function renderSettingsPage() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <SettingsPage />
      </AppProvider>
    </QueryClientProvider>
  );
}

function makeEightHoursMonday(): AvailabilityBlock[] {
  return Array.from({ length: 8 }, (_, idx) => {
    const start = 8 + idx;
    return {
      dayOfWeek: "MONDAY" as const,
      startTime: `${String(start).padStart(2, "0")}:00`,
      endTime: `${String(start + 1).padStart(2, "0")}:00`,
    };
  });
}

describe("StudyGenie Settings Page (4-Tab Real Backend Layout)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    document.documentElement.classList.remove("dark");
    setSettingsLanguage("en");
    window.history.replaceState(null, "", "/settings/study");
    window.matchMedia = vi.fn().mockImplementation((query) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    mockedApi.getSettings.mockResolvedValue(makeSettings());
    mockedApi.getCourses.mockResolvedValue(SAMPLE_COURSES);
    mockedApi.updateSettings.mockImplementation(async (patch) => {
      const base = makeSettings();
      return {
        ...base,
        ...patch,
        hasSavedSettings: true,
        ...(patch.pomodoro ? { pomodoro: patch.pomodoro } : base.pomodoro ? { pomodoro: base.pomodoro } : {}),
        languageRegion: patch.languageRegion ?? base.languageRegion,
        privacy: patch.privacy ?? base.privacy,
      };
    });
    mockedApi.updateAvailability.mockImplementation(async (slots) => slots);
  });

  it("renders only the 4 active tabs and hides dead controls (Notifications, My Data, Daily Goal, Survival Mode, Alias, Export/Delete)", async () => {
    renderSettingsPage();

    expect(screen.getByRole("tab", { name: /^Profile$/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^Study$/i })).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: /^Pomodoro$/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: /^Privacy & Experience$/i })
    ).toBeInTheDocument();

    // Hidden tabs
    expect(
      screen.queryByRole("tab", { name: /^Notifications$/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: /^My Data$/i })
    ).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText("Weekly Availability Grid")).toBeInTheDocument();
    });

    // Hidden study controls
    expect(screen.queryByText(/Daily Study Goal/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Survival Mode/i)).not.toBeInTheDocument();

    // Course exam date is read-only (no date picker / edit button)
    expect(screen.getByText("2026-06-15")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Edit exam date/i })
    ).not.toBeInTheDocument();
    expect(document.querySelector('input[type="date"]')).toBeNull();

    // Save availability persists directly without regeneration modal
    const clearBtn = screen.getByRole("button", { name: /Clear all/i });
    fireEvent.click(clearBtn);
    expect(screen.getByTestId("total-weekly-hours").textContent).toBe("0");

    const saveBtn = screen.getByRole("button", { name: /Save changes/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(mockedApi.updateAvailability).toHaveBeenCalledWith([]);
    });
    expect(
      screen.queryByText("Your schedule will be regenerated. Continue?")
    ).not.toBeInTheDocument();

    // Switch to Privacy & Experience and verify dead toggles are hidden
    fireEvent.click(
      screen.getByRole("tab", { name: /^Privacy & Experience$/i })
    );
    expect(screen.getByText("Leaderboards & Identity")).toBeInTheDocument();
    expect(screen.queryByText(/Use Anonymous Alias/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Sound Effects/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/UI Animations/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Genie Mascot/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Export Data/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Delete Account/i)).not.toBeInTheDocument();

    // Switch to Profile and verify logout-all copy clarifies refresh tokens only
    fireEvent.click(screen.getByRole("tab", { name: /^Profile$/i }));
    expect(screen.getByText(/refresh tokens/i)).toBeInTheDocument();
    expect(screen.getByText(/access tokens remain valid/i)).toBeInTheDocument();
  });

  it("applies server Pomodoro settings on returning user while keeping local browserNotifications", async () => {
    localStorage.setItem(
      POMODORO_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        focusMinutes: 30,
        shortBreakMinutes: 7,
        longBreakMinutes: 20,
        sessionsBeforeLongBreak: 3,
        autoStartBreaks: false,
        autoStartNextFocus: false,
        soundEnabled: false,
        soundVolume: 20,
        browserNotifications: true,
      })
    );

    mockedApi.getSettings.mockResolvedValue(
      makeSettings({
        hasSavedSettings: true,
        pomodoro: {
          focusMinutes: 50,
          shortBreakMinutes: 10,
          longBreakMinutes: 25,
          sessionsBeforeLongBreak: 5,
          autoStartBreaks: true,
          autoStartNextFocus: false,
          soundEnabled: true,
          soundVolume: 85,
        },
      })
    );

    renderSettingsPage();

    await waitFor(() => {
      const cached = readPomodoroSettings();
      expect(cached.focusMinutes).toBe(50);
      expect(cached.shortBreakMinutes).toBe(10);
      expect(cached.longBreakMinutes).toBe(25);
      expect(cached.sessionsBeforeLongBreak).toBe(5);
      expect(cached.autoStartBreaks).toBe(true);
      expect(cached.soundEnabled).toBe(true);
      expect(cached.soundVolume).toBe(85);
      // Local per-device permission must be preserved
      expect(cached.browserNotifications).toBe(true);
    });
  });

  it("preserves local language and Pomodoro for first-time user (hasSavedSettings: false) and uploads both on first save", async () => {
    localStorage.setItem("sg-lang", "ar");
    localStorage.setItem(
      POMODORO_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        focusMinutes: 45,
        shortBreakMinutes: 10,
        longBreakMinutes: 20,
        sessionsBeforeLongBreak: 3,
        autoStartBreaks: true,
        autoStartNextFocus: false,
        soundEnabled: false,
        soundVolume: 40,
        browserNotifications: false,
      })
    );

    mockedApi.getSettings.mockResolvedValue(
      makeSettings({
        hasSavedSettings: false,
        pomodoro: {
          focusMinutes: 25,
          shortBreakMinutes: 5,
          longBreakMinutes: 15,
          sessionsBeforeLongBreak: 4,
          autoStartBreaks: false,
          autoStartNextFocus: false,
          soundEnabled: true,
          soundVolume: 70,
        },
        languageRegion: {
          language: "en",
          timezone: "Asia/Amman",
          timeFormat: "12h",
          firstDayOfWeek: "SUNDAY",
        },
      })
    );

    window.history.replaceState(null, "", "/settings/privacy");
    renderSettingsPage();

    await waitFor(() => {
      expect(
        screen.getByRole("switch", {
          name: /إظهاري في لوحة متصدري المقررات|Show me on course leaderboards/i,
        })
      ).toBeInTheDocument();
    });

    // Server defaults must NOT overwrite localStorage
    expect(localStorage.getItem("sg-lang")).toBe("ar");
    expect(readPomodoroSettings().focusMinutes).toBe(45);
    expect(readPomodoroSettings().shortBreakMinutes).toBe(10);

    // Trigger first save by toggling leaderboard visibility
    const leaderboardSwitch = screen.getByRole("switch", {
      name: /إظهاري في لوحة متصدري المقررات|Show me on course leaderboards/i,
    });
    fireEvent.click(leaderboardSwitch);

    await waitFor(
      () => {
        expect(mockedApi.updateSettings).toHaveBeenCalled();
      },
      { timeout: 2500 }
    );

    const sentPatch = mockedApi.updateSettings.mock.calls[0]?.[0];
    expect(sentPatch?.languageRegion?.language).toBe("ar");
    expect(sentPatch?.pomodoro?.focusMinutes).toBe(45);
    expect(sentPatch?.pomodoro?.shortBreakMinutes).toBe(10);
    expect(sentPatch?.privacy?.showOnLeaderboards).toBe(false);
  });

  it("blocks selecting more than 8 hours/day in AvailabilityGrid with EN and AR alert messages", async () => {
    const onChange = vi.fn();
    setSettingsLanguage("en");
    const { rerender } = render(
      <I18nextProvider i18n={settingsI18n}>
        <AvailabilityGrid value={makeEightHoursMonday()} onChange={onChange} />
      </I18nextProvider>
    );

    // 08:00-16:00 already selected (8h). Attempting to select 16:00 on Monday must be blocked.
    const monday16 = screen.getByRole("gridcell", {
      name: /^Monday 16:00 – 17:00$/i,
    });
    fireEvent.pointerDown(monday16);

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "You can select at most 8 hours on Monday."
    );

    // Verify Arabic error message
    setSettingsLanguage("ar");
    rerender(
      <I18nextProvider i18n={settingsI18n}>
        <AvailabilityGrid value={makeEightHoursMonday()} onChange={onChange} />
      </I18nextProvider>
    );

    const monday17Ar = screen.getByRole("gridcell", {
      name: /^الإثنين 17:00 – 18:00$/,
    });
    fireEvent.pointerDown(monday17Ar);

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "لا يمكنك تحديد أكثر من 8 ساعات في يوم الإثنين."
    );
  });

  describe("Mobile Layout (<768px)", () => {
    beforeEach(() => {
      window.history.replaceState(null, "", "/settings");
      window.matchMedia = vi.fn().mockImplementation((query) => ({
        matches: query.includes("767px"),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));
    });

    it("does not show horizontal tabs on mobile and renders 4 section rows with summary", async () => {
      renderSettingsPage();

      expect(screen.queryByRole("tablist")).not.toBeInTheDocument();

      await waitFor(() => {
        expect(screen.getByText("Profile")).toBeInTheDocument();
        expect(screen.getByText("Study")).toBeInTheDocument();
        expect(screen.getByText("Pomodoro")).toBeInTheDocument();
        expect(screen.getByText("Privacy & Experience")).toBeInTheDocument();
      });

      expect(screen.queryByText("Notifications")).not.toBeInTheDocument();
      expect(screen.queryByText("My Data")).not.toBeInTheDocument();
      expect(screen.getByText(/hrs\/week available/i)).toBeInTheDocument();
    });

    it("navigates to Study detail view with mobile day switcher", async () => {
      renderSettingsPage();

      await waitFor(() => {
        expect(screen.getByText("Study")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText("Study"));

      expect(window.location.pathname).toBe("/settings/study");
      expect(screen.getByLabelText(/Back to settings/i)).toBeInTheDocument();

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: /^Mon/i })
        ).toBeInTheDocument();
        expect(
          screen.getByRole("button", { name: /^Tue/i })
        ).toBeInTheDocument();
      });

      expect(screen.queryByRole("grid")).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /Copy to days/i })
      ).toBeInTheDocument();
    });
  });
});
