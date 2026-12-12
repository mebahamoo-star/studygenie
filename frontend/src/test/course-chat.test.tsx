import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CourseChatTab } from "@/components/CourseChatTab";
import { chatService } from "@/lib/api/services";
import type { Course, Topic } from "@/lib/api/types";
import type { ChapterFileGroup } from "@/lib/chapter-utils";

const mockNavigate = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mockNavigate,
}));

vi.mock("@stomp/stompjs", () => ({
  Client: class MockClient {
    connected = false;
    activate = vi.fn();
    deactivate = vi.fn().mockResolvedValue(undefined);
    publish = vi.fn();
    subscribe = vi.fn();
  },
}));

vi.mock("@/lib/api/client", () => ({
  getApiBaseUrl: () => "http://127.0.0.1:8080",
  getStoredAccessToken: () => "mock-jwt-token",
  getStoredUser: () => ({ id: "10", fullName: "Bob", email: "bob@test.edu" }),
}));

vi.mock("@/lib/api/services", () => ({
  chatService: {
    getMessages: vi.fn(),
    getMissedMessages: vi.fn(),
    getThread: vi.fn(),
    sendMessage: vi.fn(),
    deleteMessage: vi.fn(),
    toggleBestAnswer: vi.fn(),
    togglePin: vi.fn(),
    reportMessage: vi.fn(),
    getPinned: vi.fn(),
    getTopHelpers: vi.fn(),
    getUnread: vi.fn(),
    markAsRead: vi.fn(),
    getMutes: vi.fn(),
    muteStudent: vi.fn(),
    unmuteStudent: vi.fn(),
    getGenieQuota: vi.fn(),
    retryGenie: vi.fn(),
    feedbackGenie: vi.fn(),
    reportWrongGenieAnswer: vi.fn(),
  },
}));

const sampleCourse: Course = {
  id: 42,
  name: "Algorithms",
  status: "READY",
};

const sampleTopics: Topic[] = [
  {
    id: 101,
    chapterTitle: "Chapter 1: Dynamic Programming",
    orderIndex: 1,
    estimatedHours: 2,
  },
];

const sampleChapters: ChapterFileGroup[] = [
  {
    id: "ch-1",
    chapterNumber: 1,
    title: "Chapter 1: Dynamic Programming",
    topics: sampleTopics,
    totalMinutes: 120,
  },
];

describe("CourseChatTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(chatService.markAsRead).mockResolvedValue(undefined);
    vi.mocked(chatService.getPinned).mockResolvedValue([
      {
        id: 1,
        courseId: 42,
        senderId: 1,
        senderName: "Alice",
        isCourseOwner: true,
        content: "Midterm covers Chapters 1-4",
        type: "GENERAL",
        isAnswer: false,
        pinned: true,
        replyCount: 0,
        createdAt: "2026-12-12T01:00:00",
      },
    ]);
    vi.mocked(chatService.getTopHelpers).mockResolvedValue([
      {
        studentId: 1,
        displayName: "Alice",
        acceptedAnswers: 3,
      },
    ]);
    vi.mocked(chatService.getMessages).mockResolvedValue({
      messages: [
        {
          id: 2,
          courseId: 42,
          senderId: 1,
          senderName: "Alice",
          isCourseOwner: true,
          content: "Welcome to Algorithms chat!",
          topicId: 101,
          topicTitle: "Chapter 1: Dynamic Programming",
          type: "GENERAL",
          isAnswer: false,
          pinned: false,
          replyCount: 0,
          createdAt: "2026-12-12T02:00:00",
        },
      ],
      page: 0,
      size: 30,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
      canModerate: false,
      isMuted: false,
      mutedUntil: null,
      genieDailyLimit: 10,
      genieRemainingToday: 7,
    });
    vi.mocked(chatService.getGenieQuota).mockResolvedValue({
      dailyUsed: 3,
      dailyLimit: 10,
      remainingToday: 7,
    });
  });

  it("renders General/Q&A tabs, exam banner, pinned & top helpers, and topic Review Mode link", async () => {
    render(
      <CourseChatTab
        course={sampleCourse}
        topics={sampleTopics}
        chapters={sampleChapters}
        courseExam={{ type: "Final Exam", date: "2026-12-20" }}
      />,
    );

    await screen.findByText("Welcome to Algorithms chat!");
    expect(screen.getByText("Final Exam")).toBeInTheDocument();
    expect(screen.getByText("Pinned Messages")).toBeInTheDocument();
    expect(screen.getByText("Midterm covers Chapters 1-4")).toBeInTheDocument();
    expect(screen.getByText("Top Helpers")).toBeInTheDocument();
    expect(screen.getByText("3 ans")).toBeInTheDocument();

    // Clicking topic badge navigates to Review Mode
    fireEvent.click(screen.getByTitle("Open in Review Mode"));
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "/courses/$courseId/chapters/$chapterId",
        params: { courseId: "42", chapterId: "1" },
        search: { topicId: "101" },
      }),
    );
  });

  it("switches to Q&A sub-tab, opens thread, and marks best answer", async () => {
    vi.mocked(chatService.getMessages).mockImplementation(async (_cid, params) => {
      if (params?.type === "QUESTION") {
        return {
          messages: [
            {
              id: 50,
              courseId: 42,
              senderId: 10,
              senderName: "Bob",
              isCourseOwner: false,
              content: "How does memoization differ from tabulation?",
              type: "QUESTION",
              isAnswer: false,
              pinned: false,
              replyCount: 1,
              createdAt: "2026-12-12T02:10:00",
            },
          ],
          page: 0,
          size: 30,
          totalElements: 1,
          totalPages: 1,
          hasNext: false,
          canModerate: false,
          isMuted: false,
          mutedUntil: null,
        };
      }
      return {
        messages: [],
        page: 0,
        size: 30,
        totalElements: 0,
        totalPages: 0,
        hasNext: false,
        canModerate: false,
        isMuted: false,
        mutedUntil: null,
      };
    });

    vi.mocked(chatService.getThread).mockResolvedValue({
      question: {
        id: 50,
        courseId: 42,
        senderId: 10,
        senderName: "Bob",
        isCourseOwner: false,
        content: "How does memoization differ from tabulation?",
        type: "QUESTION",
        isAnswer: false,
        pinned: false,
        replyCount: 1,
        createdAt: "2026-12-12T02:10:00",
      },
      replies: [
        {
          id: 51,
          courseId: 42,
          senderId: 1,
          senderName: "Alice",
          isCourseOwner: true,
          content: "Memoization is top-down; tabulation is bottom-up.",
          parentId: 50,
          type: "QUESTION",
          isAnswer: false,
          pinned: false,
          replyCount: 0,
          createdAt: "2026-12-12T02:12:00",
        },
      ],
    });

    vi.mocked(chatService.toggleBestAnswer).mockResolvedValue({
      id: 51,
      courseId: 42,
      senderId: 1,
      senderName: "Alice",
      isCourseOwner: true,
      content: "Memoization is top-down; tabulation is bottom-up.",
      parentId: 50,
      type: "QUESTION",
      isAnswer: true,
      pinned: false,
      replyCount: 0,
      createdAt: "2026-12-12T02:12:00",
    });

    render(<CourseChatTab course={sampleCourse} topics={sampleTopics} chapters={sampleChapters} />);

    fireEvent.click(screen.getByRole("button", { name: /Q&A/i }));
    await screen.findByText("How does memoization differ from tabulation?");

    fireEvent.click(screen.getByRole("button", { name: /1 Reply/i }));
    await screen.findByText("Memoization is top-down; tabulation is bottom-up.");

    fireEvent.click(screen.getByRole("button", { name: /Mark Best Answer/i }));
    await waitFor(() => {
      expect(chatService.toggleBestAnswer).toHaveBeenCalledWith(42, 51);
    });
  });

  it("shows @Genie autocomplete, daily quota, BOT reply citations, feedback, report, and 1-click retry", async () => {
    vi.mocked(chatService.getMessages).mockResolvedValue({
      messages: [
        {
          id: 70,
          courseId: 42,
          senderId: 10,
          senderName: "Bob",
          isCourseOwner: false,
          content: "@Genie explain DP",
          type: "GENERAL",
          isAnswer: false,
          pinned: false,
          replyCount: 2,
          createdAt: "2026-12-12T02:20:00",
        },
      ],
      page: 0,
      size: 30,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
      canModerate: false,
      isMuted: false,
      mutedUntil: null,
      genieDailyLimit: 10,
      genieRemainingToday: 7,
    });

    vi.mocked(chatService.getThread).mockResolvedValue({
      question: {
        id: 70,
        courseId: 42,
        senderId: 10,
        senderName: "Bob",
        isCourseOwner: false,
        content: "@Genie explain DP",
        type: "GENERAL",
        isAnswer: false,
        pinned: false,
        replyCount: 2,
        createdAt: "2026-12-12T02:20:00",
      },
      replies: [
        {
          id: 71,
          courseId: 42,
          senderId: null,
          senderName: "Genie",
          senderAvatarUrl: "/genie-mascot.webp",
          isCourseOwner: false,
          content: "Dynamic programming stores overlapping subproblem results.",
          parentId: 70,
          type: "BOT",
          isAnswer: false,
          pinned: false,
          replyCount: 0,
          createdAt: "2026-12-12T02:20:05",
          botStatus: "ANSWERED",
          citations: [
            { topicId: 101, chapterNumber: 1, label: "Chapter 1 / Dynamic Programming" },
          ],
          cachedFromAt: "2026-12-12T01:00:00",
          thumbsUpCount: 2,
          thumbsDownCount: 0,
          myFeedback: null,
        },
        {
          id: 72,
          courseId: 42,
          senderId: null,
          senderName: "Genie",
          senderAvatarUrl: "/genie-mascot.webp",
          isCourseOwner: false,
          content: "Genie is busy, try again",
          parentId: 70,
          type: "BOT",
          isAnswer: false,
          pinned: false,
          replyCount: 0,
          createdAt: "2026-12-12T02:21:00",
          botStatus: "ERROR",
          citations: [],
        },
      ],
    });

    vi.mocked(chatService.feedbackGenie).mockResolvedValue({
      id: 71,
      courseId: 42,
      senderId: null,
      senderName: "Genie",
      isCourseOwner: false,
      content: "Dynamic programming stores overlapping subproblem results.",
      parentId: 70,
      type: "BOT",
      isAnswer: false,
      pinned: false,
      replyCount: 0,
      createdAt: "2026-12-12T02:20:05",
      botStatus: "ANSWERED",
      citations: [{ topicId: 101, chapterNumber: 1, label: "Chapter 1 / Dynamic Programming" }],
      thumbsUpCount: 3,
      thumbsDownCount: 0,
      myFeedback: true,
    });
    vi.mocked(chatService.retryGenie).mockResolvedValue({
      id: 72,
      courseId: 42,
      senderId: null,
      senderName: "Genie",
      isCourseOwner: false,
      content: "Genie is thinking...",
      parentId: 70,
      type: "BOT",
      isAnswer: false,
      pinned: false,
      replyCount: 0,
      createdAt: "2026-12-12T02:21:00",
      botStatus: "THINKING",
    });

    render(<CourseChatTab course={sampleCourse} topics={sampleTopics} chapters={sampleChapters} />);

    await screen.findByText("@Genie explain DP");
    expect(screen.getByTestId("genie-quota-badge")).toHaveTextContent("@Genie: 7/10 left today");

    // Autocomplete when typing '@'
    const input = screen.getByPlaceholderText(/Message classmates or type @Genie/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "@g" } });
    fireEvent.click(screen.getByText(/Ask the course AI grounded/i));
    expect(input.value).toBe("@Genie ");

    // Open thread and verify Genie card UI
    fireEvent.click(screen.getByRole("button", { name: /2 Replies/i }));
    await screen.findByText("Dynamic programming stores overlapping subproblem results.");
    expect(screen.getAllByText("AI-generated, verify with your material").length).toBeGreaterThan(0);

    // Citation opens Review Mode
    fireEvent.click(screen.getByRole("button", { name: /Chapter 1 \/ Dynamic Programming/i }));
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "/courses/$courseId/chapters/$chapterId",
        params: { courseId: "42", chapterId: "1" },
        search: { topicId: "101" },
      }),
    );

    // Thumbs up
    fireEvent.click(screen.getByRole("button", { name: /^Helpful answer/i }));
    await waitFor(() => {
      expect(chatService.feedbackGenie).toHaveBeenCalledWith(42, 71, true);
    });

    // 1-click retry on error card
    fireEvent.click(screen.getByRole("button", { name: /Try again/i }));
    await waitFor(() => {
      expect(chatService.retryGenie).toHaveBeenCalledWith(42, 72);
    });
  });
});
