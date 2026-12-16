import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Client } from "@stomp/stompjs";
import { Bell, Calendar, CheckCheck, HelpCircle, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import {
  notificationService,
  type NotificationEventDto,
  type NotificationItemDto,
} from "@/lib/api/services";
import { getApiBaseUrl, getStoredAccessToken } from "@/lib/api/client";
import { useOptionalApp } from "@/lib/app-state";
import { cn } from "@/lib/utils";

function getWsUrl(): string {
  const base = getApiBaseUrl();
  if (base && (base.startsWith("http://") || base.startsWith("https://"))) {
    return base.replace(/^http/, "ws") + "/ws";
  }
  if (typeof window !== "undefined") {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}/ws`;
  }
  return "ws://127.0.0.1:8080/ws";
}

function formatRelativeTime(iso: string): string {
  try {
    const ts = new Date(iso).getTime();
    if (!Number.isFinite(ts)) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return "Just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDays = Math.floor(diffHr / 24);
    if (diffDays < 7) return `${diffDays}d ago`;
    return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

function getSourceLabel(n: NotificationItemDto): string {
  const course = n.courseName?.trim() || "Course";
  if (n.type === "EXAM_ADDED") {
    return `${course} · Exam`;
  }
  if (n.channel === "QUESTION") {
    return `${course} · Q&A`;
  }
  return `${course} · Chat`;
}

export function NotificationCenter() {
  const app = useOptionalApp();
  const userId = app?.user?.id;
  const isDemo = app?.isDemo ?? false;
  const isBackendOnline = app?.isBackendOnline ?? true;
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItemDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [unavailableIds, setUnavailableIds] = useState<Set<number>>(new Set());
  const containerRef = useRef<HTMLDivElement | null>(null);

  const fetchNotifications = useCallback(async () => {
    if (!userId || isDemo || !isBackendOnline) return;
    try {
      setLoading(true);
      const data = await notificationService.getNotifications();
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
    } catch {
      // Keep UI quiet on background fetch failure
    } finally {
      setLoading(false);
    }
  }, [userId, isDemo, isBackendOnline]);

  useEffect(() => {
    void fetchNotifications();
  }, [fetchNotifications]);

  // Listen for active-chat read updates from CourseChatTab
  useEffect(() => {
    const onUnreadSync = (e: Event) => {
      const detail = (e as CustomEvent<{ unreadCount?: number }>).detail;
      if (typeof detail?.unreadCount === "number") {
        setUnreadCount(detail.unreadCount);
      }
      void fetchNotifications();
    };
    window.addEventListener("sg-notifications-sync", onUnreadSync);
    return () => window.removeEventListener("sg-notifications-sync", onUnreadSync);
  }, [fetchNotifications]);

  // Real-time STOMP subscription for user notifications
  useEffect(() => {
    if (!userId || isDemo || !isBackendOnline) return;
    const token = getStoredAccessToken();
    if (!token) return;

    const client = new Client({
      brokerURL: getWsUrl(),
      connectHeaders: {
        Authorization: `Bearer ${token}`,
      },
      beforeConnect: () => {
        const latest = getStoredAccessToken();
        if (latest) {
          client.connectHeaders = { Authorization: `Bearer ${latest}` };
        }
      },
      reconnectDelay: 5000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
      onConnect: () => {
        client.subscribe(`/topic/users/${userId}/notifications`, (frame) => {
          try {
            const event = JSON.parse(frame.body) as NotificationEventDto;
            if (event.notification) {
              setNotifications((prev) => {
                const filtered = prev.filter((item) => item.id !== event.notification.id);
                return [event.notification, ...filtered].slice(0, 50);
              });
              if (event.notification.type === "CHAT_MESSAGE" && event.notification.courseId) {
                window.dispatchEvent(
                  new CustomEvent("sg-chat-unread-refresh", {
                    detail: {
                      courseId: event.notification.courseId,
                      channel: event.notification.channel,
                    },
                  })
                );
              }
            }
            if (typeof event.unreadCount === "number") {
              setUnreadCount(event.unreadCount);
            }
          } catch {
            // ignore malformed frame
          }
        });
      },
    });

    client.activate();
    return () => {
      void client.deactivate();
    };
  }, [userId, isDemo, isBackendOnline]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      void fetchNotifications();
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      await notificationService.markAllAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnreadCount(0);
    } catch {
      toast.error("Failed to mark notifications as read.");
    }
  };

  const handleNotificationClick = async (item: NotificationItemDto) => {
    let resolvedItem = item;
    try {
      const res = await notificationService.markAsRead(item.id);
      if (res.notifications.length > 0) {
        resolvedItem = res.notifications[0]!;
      } else {
        resolvedItem = { ...item, read: true };
      }
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? resolvedItem : n))
      );
      setUnreadCount(res.unreadCount);
    } catch {
      // Optimistically mark read locally
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, read: true } : n))
      );
      if (!item.read) {
        setUnreadCount((c) => Math.max(0, c - 1));
      }
    }

    if (!resolvedItem.available) {
      setUnavailableIds((prev) => new Set(prev).add(item.id));
      toast.info("No longer available");
      return;
    }

    setOpen(false);

    if (resolvedItem.type === "CHAT_MESSAGE" && resolvedItem.courseId) {
      const search: Record<string, string> = {
        courseId: String(resolvedItem.courseId),
        tab: "chat",
        channel: resolvedItem.channel === "QUESTION" ? "QUESTION" : "GENERAL",
      };
      if (resolvedItem.sourceId) {
        search.messageId = String(resolvedItem.sourceId);
      }
      if (resolvedItem.parentSourceId) {
        search.threadId = String(resolvedItem.parentSourceId);
      }
      const qs = new URLSearchParams(search).toString();
      window.dispatchEvent(new CustomEvent("sg-open-chat-notification", { detail: search }));
      void navigate({ to: `/courses?${qs}` as any });
      return;
    }

    if (resolvedItem.type === "EXAM_ADDED") {
      const search: Record<string, string> = {};
      if (resolvedItem.sourceId) {
        search.highlightExamId = String(resolvedItem.sourceId);
      }
      if (resolvedItem.courseId) {
        search.courseId = String(resolvedItem.courseId);
      }
      const qs = new URLSearchParams(search).toString();
      window.dispatchEvent(new CustomEvent("sg-open-exam-notification", { detail: search }));
      void navigate({ to: (qs ? `/challenges?${qs}` : "/challenges") as any });
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        aria-label="Notifications"
        title="Notifications"
        data-testid="notification-bell-button"
        className="relative grid h-9 w-9 sm:h-10 sm:w-10 place-items-center rounded-full bg-card text-foreground shadow-soft transition hover:scale-105 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Bell className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
        {unreadCount > 0 && (
          <span
            data-testid="notification-unread-badge"
            className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-destructive-foreground shadow-xs ring-2 ring-background"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          data-testid="notification-panel"
          role="dialog"
          aria-label="Notifications"
          className="fixed inset-x-3 top-16 z-50 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 rounded-2xl border border-border bg-card text-card-foreground shadow-xl overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-foreground">Notifications</h3>
              {unreadCount > 0 && (
                <span className="rounded-full bg-destructive/15 px-2 py-0.5 text-[11px] font-bold text-destructive">
                  {unreadCount} new
                </span>
              )}
            </div>
            {notifications.some((n) => !n.read) && (
              <button
                type="button"
                onClick={() => void handleMarkAllAsRead()}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-primary transition hover:bg-primary/10"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all as read
              </button>
            )}
          </div>

          <div className="max-h-[70vh] sm:max-h-96 overflow-y-auto divide-y divide-border/50">
            {loading && notifications.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                Loading notifications...
              </div>
            ) : notifications.length === 0 ? (
              <div className="p-8 text-center space-y-2" data-testid="notification-empty-state">
                <div className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-muted text-muted-foreground">
                  <Bell className="h-5 w-5" />
                </div>
                <p className="text-sm font-semibold text-foreground">You're all caught up!</p>
                <p className="text-xs text-muted-foreground">
                  New course messages and classmate exams will appear here.
                </p>
              </div>
            ) : (
              notifications.map((item) => {
                const isUnavailable = !item.available || unavailableIds.has(item.id);
                const Icon =
                  item.type === "EXAM_ADDED"
                    ? Calendar
                    : item.channel === "QUESTION"
                      ? HelpCircle
                      : MessageSquare;

                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`notification-item-${item.id}`}
                    onClick={() => void handleNotificationClick(item)}
                    className={cn(
                      "w-full text-left px-4 py-3 flex items-start gap-3 transition hover:bg-muted/60",
                      !item.read && "bg-primary/5 dark:bg-primary/10"
                    )}
                  >
                    <div
                      className={cn(
                        "mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full",
                        item.type === "EXAM_ADDED"
                          ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                          : item.channel === "QUESTION"
                            ? "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400"
                            : "bg-primary/15 text-primary"
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                          {getSourceLabel(item)}
                        </span>
                        <span className="shrink-0 text-[11px] text-muted-foreground">
                          {formatRelativeTime(item.updatedAt)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-foreground">
                          {item.senderName || "Classmate"}
                        </span>
                        {item.unreadCount > 1 && (
                          <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold text-primary">
                            {item.unreadCount} new
                          </span>
                        )}
                      </div>

                      {isUnavailable ? (
                        <p className="text-xs italic text-muted-foreground">
                          No longer available
                        </p>
                      ) : (
                        <p className="line-clamp-2 text-xs text-muted-foreground">
                          {item.preview}
                        </p>
                      )}
                    </div>

                    {!item.read && (
                      <span
                        aria-label="Unread"
                        className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary"
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
