import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NotificationCenter } from "@/components/NotificationCenter";
import { notificationService } from "@/lib/api/services";

const mockNavigate = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mockNavigate,
}));

vi.mock("@stomp/stompjs", () => ({
  Client: class MockClient {
    activate = vi.fn();
    deactivate = vi.fn().mockResolvedValue(undefined);
  },
}));

vi.mock("@/lib/app-state", () => ({
  useOptionalApp: () => ({
    user: { id: 2, fullName: "Account B", email: "b@test.com" },
    isDemo: false,
    isBackendOnline: true,
  }),
}));

vi.mock("@/lib/api/client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/client")>("@/lib/api/client");
  return {
    ...actual,
    getStoredAccessToken: () => "test-token",
  };
});

vi.mock("@/lib/api/services", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/services")>("@/lib/api/services");
  return {
    ...actual,
    notificationService: {
      getNotifications: vi.fn(),
      markAsRead: vi.fn(),
      markAllAsRead: vi.fn(),
      setActiveChat: vi.fn(),
    },
  };
});

describe("NotificationCenter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders bell badge, opens panel, marks read, navigates to chat & exam, and handles deleted items", async () => {
    const items = [
      {
        id: 101,
        type: "CHAT_MESSAGE" as const,
        courseId: 10,
        courseName: "Data Structures",
        channel: "GENERAL",
        sourceId: 55,
        parentSourceId: null,
        senderId: 1,
        senderName: "Account A",
        preview: "Hey everyone, check slide 4!",
        unreadCount: 2,
        read: false,
        available: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: 102,
        type: "EXAM_ADDED" as const,
        courseId: 20,
        courseName: "Operating Systems",
        channel: "EXAM",
        sourceId: 88,
        parentSourceId: null,
        senderId: 1,
        senderName: "Account A",
        preview: "Midterm · 2026-12-22",
        unreadCount: 1,
        read: false,
        available: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: 103,
        type: "CHAT_MESSAGE" as const,
        courseId: 10,
        courseName: "Data Structures",
        channel: "QUESTION",
        sourceId: 99,
        parentSourceId: null,
        senderId: 1,
        senderName: "Account A",
        preview: "Deleted message",
        unreadCount: 1,
        read: true,
        available: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    vi.mocked(notificationService.getNotifications).mockResolvedValue({
      notifications: items,
      unreadCount: 2,
    });
    vi.mocked(notificationService.markAsRead).mockImplementation(async (id) => {
      const target = items.find((i) => i.id === id)!;
      return {
        notifications: [{ ...target, read: true }],
        unreadCount: 1,
      };
    });
    vi.mocked(notificationService.markAllAsRead).mockResolvedValue({ unreadCount: 0 });

    render(<NotificationCenter />);

    const badge = await screen.findByTestId("notification-unread-badge");
    expect(badge.textContent).toBe("2");

    fireEvent.click(screen.getByTestId("notification-bell-button"));
    expect(await screen.findByTestId("notification-panel")).toBeInTheDocument();

    // Deleted item shows "No longer available" and grouped chat item shows "2 new"
    expect(screen.getByText("No longer available")).toBeInTheDocument();
    expect(screen.getAllByText("2 new").length).toBeGreaterThanOrEqual(1);

    // Click chat notification -> marks read and navigates to course chat message
    fireEvent.click(screen.getByTestId("notification-item-101"));
    await waitFor(() => {
      expect(notificationService.markAsRead).toHaveBeenCalledWith(101);
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/courses?courseId=10&tab=chat&channel=GENERAL&messageId=55",
      });
    });

    // Reopen panel and click exam notification -> navigates to classmate challenges highlight
    fireEvent.click(screen.getByTestId("notification-bell-button"));
    fireEvent.click(await screen.findByTestId("notification-item-102"));
    await waitFor(() => {
      expect(notificationService.markAsRead).toHaveBeenCalledWith(102);
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/challenges?highlightExamId=88&courseId=20",
      });
    });
  });

  it("shows empty state when there are no notifications", async () => {
    vi.mocked(notificationService.getNotifications).mockResolvedValue({
      notifications: [],
      unreadCount: 0,
    });

    render(<NotificationCenter />);
    fireEvent.click(screen.getByTestId("notification-bell-button"));

    expect(await screen.findByTestId("notification-empty-state")).toBeInTheDocument();
    expect(screen.getByText("You're all caught up!")).toBeInTheDocument();
  });
});
