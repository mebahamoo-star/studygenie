import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Client } from "@stomp/stompjs";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Flag,
  HelpCircle,
  Loader2,
  MessageSquare,
  Pin,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldBan,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { getApiBaseUrl, getStoredAccessToken, getStoredUser } from "@/lib/api/client";
import { chatService, notificationService } from "@/lib/api/services";
import type {
  ChatEventDto,
  ChatMessageDto,
  ChatMessageType,
  ChatMuteDto,
  Course,
  TopHelperDto,
  Topic,
} from "@/lib/api/types";
import type { ChapterFileGroup } from "@/lib/chapter-utils";
import { saveActiveCourse } from "@/lib/courses-util";
import { cn } from "@/lib/utils";

const MAX_MESSAGE_LENGTH = 2000;
const GENIE_TRIGGER_RE = /(?:^|\s)@genie(?:\b|(?=\s|$|[.,!?:;]))/i;
const GENIE_MENTION_PREFIX_RE = /(?:^|\s)@(?:g(?:e(?:n(?:i(?:e)?)?)?)?)?$/i;

interface CourseExamSummary {
  type?: string;
  date: string;
  professor?: string;
}

interface CourseChatTabProps {
  course: Course;
  topics: Topic[];
  chapters: ChapterFileGroup[];
  courseExam?: CourseExamSummary | null;
  onMarkRead?: () => void;
  initialChannel?: "GENERAL" | "QUESTION";
  targetMessageId?: number | null;
  targetThreadId?: number | null;
}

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

function daysUntilDate(dateStr: string): number {
  const target = new Date(`${dateStr}T00:00:00`);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function formatDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

function insertGenieAutocomplete(value: string): string {
  if (GENIE_MENTION_PREFIX_RE.test(value)) {
    return value.replace(GENIE_MENTION_PREFIX_RE, (m) => (m.startsWith(" ") ? " @Genie " : "@Genie "));
  }
  return value ? `${value.trimEnd()} @Genie ` : "@Genie ";
}

export function CourseChatTab({
  course,
  topics,
  chapters,
  courseExam,
  onMarkRead,
  initialChannel,
  targetMessageId,
  targetThreadId,
}: CourseChatTabProps) {
  const nav = useNavigate();
  const currentUser = getStoredUser();

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.setAttribute("data-focus-screen", "true");
    return () => {
      document.documentElement.removeAttribute("data-focus-screen");
    };
  }, []);
  const currentUserId = currentUser?.id ? Number(currentUser.id) : null;
  const courseId = Number(course.id);
  const hasServerCourseId = Number.isFinite(courseId) && courseId > 0;

  const [subTab, setSubTab] = useState<Exclude<ChatMessageType, "BOT">>(
    initialChannel === "QUESTION" ? "QUESTION" : "GENERAL"
  );
  const [highlightedMessageId, setHighlightedMessageId] = useState<number | null>(null);
  const handledTargetRef = useRef<string | null>(null);
  const [selectedTopicId, setSelectedTopicId] = useState<string>("all");
  const [messages, setMessages] = useState<ChatMessageDto[]>([]);
  const [pinnedMessages, setPinnedMessages] = useState<ChatMessageDto[]>([]);
  const [topHelpers, setTopHelpers] = useState<TopHelperDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [canModerate, setCanModerate] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [mutedUntil, setMutedUntil] = useState<string | null>(null);
  const [membershipError, setMembershipError] = useState<string | null>(null);

  // Genie quota state
  const [genieDailyLimit, setGenieDailyLimit] = useState<number>(10);
  const [genieRemainingToday, setGenieRemainingToday] = useState<number>(10);

  // WebSocket state
  const [wsConnected, setWsConnected] = useState(false);
  const stompClientRef = useRef<Client | null>(null);
  const lastSeenIdRef = useRef<number>(0);
  const hasConnectedOnceRef = useRef(false);

  // Composer state
  const [draft, setDraft] = useState("");
  const [composerTopicId, setComposerTopicId] = useState<string>("");
  const [sending, setSending] = useState(false);
  const mainInputRef = useRef<HTMLInputElement | null>(null);

  // Thread drawer state
  const [activeThreadId, setActiveThreadId] = useState<number | null>(null);
  const [threadQuestion, setThreadQuestion] = useState<ChatMessageDto | null>(null);
  const [threadReplies, setThreadReplies] = useState<ChatMessageDto[]>([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [replyDraft, setReplyDraft] = useState("");
  const [replySending, setReplySending] = useState(false);

  // Moderation dialogs
  const [reportTarget, setReportTarget] = useState<ChatMessageDto | null>(null);
  const [reportMode, setReportMode] = useState<"MESSAGE" | "WRONG_GENIE">("MESSAGE");
  const [reportReason, setReportReason] = useState("Spam or off-topic");
  const [reportDetails, setReportDetails] = useState("");
  const [reporting, setReporting] = useState(false);

  const [mutesOpen, setMutesOpen] = useState(false);
  const [mutedList, setMutedList] = useState<ChatMuteDto[]>([]);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const showMainAutocomplete = useMemo(() => GENIE_MENTION_PREFIX_RE.test(draft), [draft]);
  const showReplyAutocomplete = useMemo(() => GENIE_MENTION_PREFIX_RE.test(replyDraft), [replyDraft]);

  // Map topicId -> chapterNumber for Review Mode deep links
  const topicToChapterMap = useMemo(() => {
    const map = new Map<number, number>();
    chapters.forEach((ch) => {
      ch.topics.forEach((t) => {
        if (t.id != null) {
          map.set(Number(t.id), ch.chapterNumber);
        }
      });
    });
    return map;
  }, [chapters]);

  const topicOptions = useMemo(() => {
    return topics
      .filter((t) => t.id != null)
      .map((t) => ({
        id: String(t.id),
        title: t.chapterTitle || t.name || t.title || `Topic ${t.id}`,
      }));
  }, [topics]);

  const updateLastSeen = useCallback((list: ChatMessageDto[]) => {
    for (const m of list) {
      if (m.id > lastSeenIdRef.current) {
        lastSeenIdRef.current = m.id;
      }
    }
  }, []);

  const refreshGenieQuota = useCallback(async () => {
    if (!hasServerCourseId) return;
    try {
      const q = await chatService.getGenieQuota(courseId);
      setGenieDailyLimit(q.dailyLimit);
      setGenieRemainingToday(q.remainingToday);
    } catch {
      // Non-fatal
    }
  }, [courseId, hasServerCourseId]);

  const loadSidebar = useCallback(async () => {
    if (!hasServerCourseId) return;
    try {
      const [pinned, helpers] = await Promise.all([
        chatService.getPinned(courseId),
        chatService.getTopHelpers(courseId),
      ]);
      setPinnedMessages(pinned);
      setTopHelpers(helpers);
    } catch {
      // Non-fatal
    }
  }, [courseId, hasServerCourseId]);

  const loadMessages = useCallback(
    async (targetPage = 0, appendOlder = false) => {
      if (!hasServerCourseId) {
        setLoading(false);
        return;
      }
      if (appendOlder) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setMembershipError(null);
      try {
        const res = await chatService.getMessages(courseId, {
          page: targetPage,
          size: 30,
          type: subTab,
          topicId: selectedTopicId !== "all" ? Number(selectedTopicId) : undefined,
        });
        const chronological = [...res.messages].reverse();
        updateLastSeen(res.messages);
        setMessages((prev) => (appendOlder ? [...chronological, ...prev] : chronological));
        setPage(res.page);
        setHasNext(res.hasNext);
        setCanModerate(res.canModerate);
        setIsMuted(res.isMuted);
        setMutedUntil(res.mutedUntil ?? null);
        if (typeof res.genieDailyLimit === "number") {
          setGenieDailyLimit(res.genieDailyLimit);
        }
        if (typeof res.genieRemainingToday === "number") {
          setGenieRemainingToday(res.genieRemainingToday);
        }
        onMarkRead?.();
        void chatService.markAsRead(courseId).catch(() => {});
      } catch (err: any) {
        const msg = err?.message || "Unable to load course chat.";
        setMembershipError(msg);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [courseId, hasServerCourseId, onMarkRead, selectedTopicId, subTab, updateLastSeen],
  );

  useEffect(() => {
    void loadMessages(0, false);
  }, [loadMessages]);

  useEffect(() => {
    void loadSidebar();
  }, [loadSidebar]);

  // Report active chat view so backend suppresses notifications for the chat currently being viewed
  useEffect(() => {
    if (!hasServerCourseId) return;
    let active = true;
    void notificationService
      .setActiveChat(courseId, subTab)
      .then((res) => {
        if (active) {
          window.dispatchEvent(new CustomEvent("sg-notifications-sync", { detail: { unreadCount: res.unreadCount } }));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      void notificationService.setActiveChat(null).catch(() => {});
    };
  }, [courseId, hasServerCourseId, subTab]);

  // Switch subTab when initialChannel changes from a notification click
  useEffect(() => {
    if (initialChannel === "QUESTION" || initialChannel === "GENERAL") {
      setSubTab(initialChannel);
    }
  }, [initialChannel]);

  // Open thread drawer
  const openThread = useCallback(
    async (questionId: number) => {
      setActiveThreadId(questionId);
      setThreadLoading(true);
      try {
        const res = await chatService.getThread(courseId, questionId);
        setThreadQuestion(res.question);
        setThreadReplies(res.replies);
      } catch (err: any) {
        toast.error(err?.message || "Failed to load thread.");
        setActiveThreadId(null);
      } finally {
        setThreadLoading(false);
      }
    },
    [courseId],
  );

  // Scroll to and highlight targetMessageId when opened from a notification
  useEffect(() => {
    if (!targetMessageId || loading) return;
    const key = `${courseId}-${subTab}-${targetMessageId}-${targetThreadId ?? ""}`;
    if (handledTargetRef.current === key) return;

    if (targetThreadId) {
      handledTargetRef.current = key;
      void openThread(targetThreadId);
      setHighlightedMessageId(targetMessageId);
      const timer = setTimeout(() => setHighlightedMessageId(null), 2500);
      return () => clearTimeout(timer);
    }

    const el = document.querySelector(`[data-message-id="${targetMessageId}"]`);
    if (el) {
      handledTargetRef.current = key;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setHighlightedMessageId(targetMessageId);
      const timer = setTimeout(() => setHighlightedMessageId(null), 2500);
      return () => clearTimeout(timer);
    }
  }, [courseId, subTab, targetMessageId, targetThreadId, loading, messages, openThread]);

  // Handle incoming STOMP events
  const handleChatEvent = useCallback(
    (event: ChatEventDto) => {
      if (event.eventType === "MESSAGE_CREATED" && event.message) {
        const msg = event.message;
        updateLastSeen([msg]);

        if (msg.parentId) {
          setMessages((prev) =>
            prev.map((m) => (m.id === msg.parentId ? { ...m, replyCount: m.replyCount + 1 } : m)),
          );
          if (activeThreadId === msg.parentId) {
            setThreadReplies((prev) =>
              prev.some((r) => r.id === msg.id) ? prev : [...prev, msg],
            );
          }
        } else {
          const matchesType = msg.type === subTab;
          const matchesTopic =
            selectedTopicId === "all" || String(msg.topicId ?? "") === selectedTopicId;
          if (matchesType && matchesTopic) {
            setMessages((prev) =>
              prev.some((m) => m.id === msg.id) ? prev : [...prev, msg],
            );
          }
          if (
            msg.senderId != null &&
            currentUserId !== null &&
            msg.senderId === currentUserId &&
            GENIE_TRIGGER_RE.test(msg.content)
          ) {
            void openThread(msg.id);
          }
        }
        void chatService.markAsRead(courseId).catch(() => {});
        onMarkRead?.();
      } else if (event.eventType === "MESSAGE_UPDATED" && event.message) {
        const updated = event.message;
        setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        setPinnedMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        setThreadReplies((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        if (threadQuestion && threadQuestion.id === updated.id) {
          setThreadQuestion(updated);
        }
        if (updated.type === "BOT" && updated.botStatus && updated.botStatus !== "THINKING") {
          void refreshGenieQuota();
        }
      } else if (event.eventType === "MESSAGE_DELETED" && event.messageId) {
        setMessages((prev) => prev.filter((m) => m.id !== event.messageId));
        setPinnedMessages((prev) => prev.filter((m) => m.id !== event.messageId));
        setThreadReplies((prev) => prev.filter((r) => r.id !== event.messageId));
        if (event.parentId) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === event.parentId ? { ...m, replyCount: Math.max(0, m.replyCount - 1) } : m,
            ),
          );
        }
        if (activeThreadId === event.messageId) {
          setActiveThreadId(null);
        }
      } else if (event.eventType === "MESSAGE_PINNED" && event.message) {
        const updated = event.message;
        setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        void loadSidebar();
      } else if (event.eventType === "ANSWER_MARKED" && event.message) {
        const updated = event.message;
        setThreadReplies((prev) =>
          prev.map((r) =>
            r.id === updated.id
              ? updated
              : updated.isAnswer
                ? { ...r, isAnswer: false }
                : r,
          ),
        );
        void loadSidebar();
      } else if (event.eventType === "USER_MUTED" && event.targetStudentId === currentUserId) {
        setIsMuted(true);
        toast.error("You have been muted in this course chat.");
      } else if (event.eventType === "USER_UNMUTED" && event.targetStudentId === currentUserId) {
        setIsMuted(false);
        setMutedUntil(null);
        toast.success("You have been unmuted in this course chat.");
      }
    },
    [
      activeThreadId,
      courseId,
      currentUserId,
      loadSidebar,
      onMarkRead,
      openThread,
      refreshGenieQuota,
      selectedTopicId,
      subTab,
      threadQuestion,
      updateLastSeen,
    ],
  );

  // Keep latest event handler in ref so STOMP subscription never goes stale
  const eventHandlerRef = useRef(handleChatEvent);
  useEffect(() => {
    eventHandlerRef.current = handleChatEvent;
  }, [handleChatEvent]);

  // Connect STOMP over WebSocket + fetch missed messages on reconnect
  useEffect(() => {
    if (!hasServerCourseId || membershipError) return;
    const token = getStoredAccessToken();
    if (!token) return;

    const client = new Client({
      brokerURL: getWsUrl(),
      connectHeaders: {
        Authorization: `Bearer ${token}`,
      },
      reconnectDelay: 3000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
      onConnect: async () => {
        setWsConnected(true);
        client.subscribe(`/topic/courses/${courseId}/chat`, (frame) => {
          try {
            const event = JSON.parse(frame.body) as ChatEventDto;
            eventHandlerRef.current(event);
          } catch {
            // ignore malformed frame
          }
        });
        client.subscribe("/user/queue/errors", (frame) => {
          try {
            const err = JSON.parse(frame.body);
            if (err?.message) toast.error(err.message);
          } catch {
            // ignore
          }
        });

        if (hasConnectedOnceRef.current && lastSeenIdRef.current > 0) {
          try {
            const missed = await chatService.getMissedMessages(courseId, lastSeenIdRef.current);
            if (missed.length > 0) {
              updateLastSeen(missed);
              missed.forEach((m) =>
                eventHandlerRef.current({
                  eventType: "MESSAGE_CREATED",
                  message: m,
                  messageId: m.id,
                  parentId: m.parentId,
                }),
              );
            }
          } catch {
            // ignore reconnect catch-up error
          }
        }
        hasConnectedOnceRef.current = true;
      },
      onDisconnect: () => setWsConnected(false),
      onWebSocketClose: () => setWsConnected(false),
      onStompError: () => setWsConnected(false),
    });

    client.activate();
    stompClientRef.current = client;

    return () => {
      setWsConnected(false);
      void client.deactivate();
      stompClientRef.current = null;
    };
  }, [courseId, hasServerCourseId, membershipError, updateLastSeen]);

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const content = draft.trim();
    if (!content || sending || isMuted) return;
    if (content.length > MAX_MESSAGE_LENGTH) {
      toast.error(`Message cannot exceed ${MAX_MESSAGE_LENGTH} characters.`);
      return;
    }

    const topicIdVal =
      composerTopicId && composerTopicId !== ""
        ? Number(composerTopicId)
        : selectedTopicId !== "all"
          ? Number(selectedTopicId)
          : null;

    setSending(true);
    try {
      if (stompClientRef.current?.connected) {
        stompClientRef.current.publish({
          destination: `/app/courses/${courseId}/chat.send`,
          body: JSON.stringify({
            content,
            type: subTab,
            topicId: topicIdVal,
          }),
        });
        setDraft("");
      } else {
        const created = await chatService.sendMessage(courseId, {
          content,
          type: subTab,
          topicId: topicIdVal,
        });
        setDraft("");
        handleChatEvent({
          eventType: "MESSAGE_CREATED",
          message: created,
          messageId: created.id,
        });
        if (GENIE_TRIGGER_RE.test(created.content)) {
          void openThread(created.id);
        }
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to send message.");
    } finally {
      setSending(false);
    }
  };

  const handleSendReply = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeThreadId || replySending || isMuted) return;
    const content = replyDraft.trim();
    if (!content) return;
    if (content.length > MAX_MESSAGE_LENGTH) {
      toast.error(`Reply cannot exceed ${MAX_MESSAGE_LENGTH} characters.`);
      return;
    }

    setReplySending(true);
    try {
      if (stompClientRef.current?.connected) {
        stompClientRef.current.publish({
          destination: `/app/courses/${courseId}/chat.send`,
          body: JSON.stringify({
            content,
            type: "QUESTION",
            parentId: activeThreadId,
          }),
        });
        setReplyDraft("");
      } else {
        const created = await chatService.sendMessage(courseId, {
          content,
          type: "QUESTION",
          parentId: activeThreadId,
        });
        setReplyDraft("");
        handleChatEvent({
          eventType: "MESSAGE_CREATED",
          message: created,
          messageId: created.id,
          parentId: activeThreadId,
        });
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to send reply.");
    } finally {
      setReplySending(false);
    }
  };

  const handleOpenTopicReview = (topicId: number, explicitChapterNumber?: number) => {
    saveActiveCourse({ ...course, topics });
    const chapterNum = explicitChapterNumber ?? topicToChapterMap.get(topicId) ?? 1;
    nav({
      to: "/courses/$courseId/chapters/$chapterId",
      params: {
        courseId: String(course.id || course.name),
        chapterId: String(chapterNum),
      },
      search: { topicId: String(topicId) },
    } as any);
  };

  const handleDelete = async (messageId: number) => {
    try {
      await chatService.deleteMessage(courseId, messageId);
      handleChatEvent({ eventType: "MESSAGE_DELETED", messageId });
      toast.success("Message deleted.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete message.");
    }
  };

  const handleTogglePin = async (messageId: number) => {
    try {
      const updated = await chatService.togglePin(courseId, messageId);
      handleChatEvent({ eventType: "MESSAGE_PINNED", message: updated, messageId });
    } catch (err: any) {
      toast.error(err?.message || "Failed to update pin.");
    }
  };

  const handleToggleBestAnswer = async (replyId: number) => {
    try {
      const updated = await chatService.toggleBestAnswer(courseId, replyId);
      handleChatEvent({ eventType: "ANSWER_MARKED", message: updated, messageId: replyId });
    } catch (err: any) {
      toast.error(err?.message || "Failed to mark best answer.");
    }
  };

  const handleGenieFeedback = async (messageId: number, helpful: boolean) => {
    try {
      const updated = await chatService.feedbackGenie(courseId, messageId, helpful);
      handleChatEvent({ eventType: "MESSAGE_UPDATED", message: updated, messageId });
    } catch (err: any) {
      toast.error(err?.message || "Failed to submit feedback.");
    }
  };

  const handleRetryGenie = async (messageId: number) => {
    try {
      const updated = await chatService.retryGenie(courseId, messageId);
      handleChatEvent({ eventType: "MESSAGE_UPDATED", message: updated, messageId });
    } catch (err: any) {
      toast.error(err?.message || "Failed to retry Genie.");
    }
  };

  const handleMute = async (studentId: number, studentName: string) => {
    try {
      await chatService.muteStudent(courseId, {
        studentId,
        reason: "Muted by course moderator",
        durationMinutes: 60,
      });
      toast.success(`${studentName} muted for 60 minutes.`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to mute student.");
    }
  };

  const openReportModal = (msg: ChatMessageDto, mode: "MESSAGE" | "WRONG_GENIE") => {
    setReportTarget(msg);
    setReportMode(mode);
    setReportReason(
      mode === "WRONG_GENIE" ? "Inaccurate or off-material answer" : "Spam or off-topic",
    );
    setReportDetails("");
  };

  const handleSubmitReport = async () => {
    if (!reportTarget) return;
    setReporting(true);
    try {
      if (reportMode === "WRONG_GENIE") {
        await chatService.reportWrongGenieAnswer(courseId, reportTarget.id, {
          reason: reportReason,
          details: reportDetails.trim() || undefined,
        });
        toast.success("Wrong Genie answer reported for review.");
      } else {
        await chatService.reportMessage(courseId, reportTarget.id, {
          reason: reportReason,
          details: reportDetails.trim() || undefined,
        });
        toast.success("Message reported to moderators.");
      }
      setReportTarget(null);
      setReportDetails("");
    } catch (err: any) {
      toast.error(err?.message || "Failed to submit report.");
    } finally {
      setReporting(false);
    }
  };

  const openMutesModal = async () => {
    setMutesOpen(true);
    try {
      const list = await chatService.getMutes(courseId);
      setMutedList(list);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load muted users.");
    }
  };

  const handleUnmute = async (studentId: number) => {
    try {
      await chatService.unmuteStudent(courseId, studentId);
      setMutedList((prev) => prev.filter((m) => m.studentId !== studentId));
      toast.success("Student unmuted.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to unmute student.");
    }
  };

  const renderGenieCard = (reply: ChatMessageDto) => {
    const isThinking = reply.botStatus === "THINKING";
    const isError = reply.botStatus === "ERROR";
    const isLimit = reply.botStatus === "LIMIT_REACHED";

    return (
      <div
        key={reply.id}
        data-testid={`genie-reply-${reply.id}`}
        className="rounded-xl border border-indigo-500/35 bg-gradient-to-br from-indigo-500/10 via-sky-500/5 to-background p-3.5 text-sm shadow-2xs"
      >
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src="/genie-mascot.webp"
              alt="Genie"
              className="h-6 w-6 rounded-full border border-indigo-400/40 bg-indigo-500/10 object-cover"
            />
            <span className="font-bold text-foreground">Genie</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-300">
              <Sparkles className="h-2.5 w-2.5" />
              Course AI
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {reply.cachedFromAt && (
              <span
                title={`Original answer from ${formatDateTime(reply.cachedFromAt)}`}
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground"
              >
                <Clock className="h-2.5 w-2.5" />
                Cached {formatDateTime(reply.cachedFromAt)}
              </span>
            )}
            <span className="text-[10px] text-muted-foreground">
              {formatTime(reply.createdAt)}
            </span>
          </div>
        </div>

        <div className="mt-2 whitespace-pre-wrap break-words text-foreground">
          {isThinking ? (
            <span className="inline-flex items-center gap-2 text-xs font-medium text-indigo-600 dark:text-indigo-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Genie is thinking...
            </span>
          ) : (
            reply.content
          )}
        </div>

        {/* Review Mode Citation Links */}
        {reply.citations && reply.citations.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {reply.citations.map((cit) => (
              <button
                key={cit.topicId}
                type="button"
                onClick={() => handleOpenTopicReview(cit.topicId, cit.chapterNumber)}
                className="inline-flex items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-500/20 dark:text-indigo-300"
              >
                <BookOpen className="h-3 w-3" />
                {cit.label}
              </button>
            ))}
          </div>
        )}

        {isError && (
          <div className="mt-2.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 gap-1.5 rounded-lg border-indigo-500/40 text-xs text-indigo-600 hover:bg-indigo-500/10 dark:text-indigo-300"
              onClick={() => void handleRetryGenie(reply.id)}
            >
              <RotateCcw className="h-3 w-3" />
              Try again
            </Button>
          </div>
        )}

        {/* Footer: verification disclaimer + feedback + report wrong + admin/owner delete */}
        {!isThinking && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-indigo-500/15 pt-2">
            <span className="text-[10px] italic text-muted-foreground">
              AI-generated, verify with your material
            </span>

            <div className="flex items-center gap-1">
              {!isError && !isLimit && (
                <>
                  <button
                    type="button"
                    aria-label="Helpful answer"
                    onClick={() => void handleGenieFeedback(reply.id, true)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] transition",
                      reply.myFeedback === true
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <ThumbsUp className="h-3 w-3" />
                    {(reply.thumbsUpCount ?? 0) > 0 && <span>{reply.thumbsUpCount}</span>}
                  </button>
                  <button
                    type="button"
                    aria-label="Unhelpful answer"
                    onClick={() => void handleGenieFeedback(reply.id, false)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] transition",
                      reply.myFeedback === false
                        ? "bg-destructive/15 text-destructive"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <ThumbsDown className="h-3 w-3" />
                    {(reply.thumbsDownCount ?? 0) > 0 && <span>{reply.thumbsDownCount}</span>}
                  </button>
                  <button
                    type="button"
                    onClick={() => openReportModal(reply, "WRONG_GENIE")}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-amber-600"
                  >
                    <Flag className="h-3 w-3" />
                    <span>Report wrong answer</span>
                  </button>
                </>
              )}
              {canModerate && (
                <button
                  type="button"
                  title="Delete Genie reply"
                  onClick={() => void handleDelete(reply.id)}
                  className="rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  if (!hasServerCourseId) {
    return (
      <div className="rounded-2xl border border-border/60 bg-card p-6 text-center text-sm text-muted-foreground">
        Save or join this course on the server to access per-course chat.
      </div>
    );
  }

  if (membershipError) {
    return (
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-6 text-center">
        <ShieldBan className="mx-auto mb-2 h-8 w-8 text-amber-500" />
        <p className="text-sm font-semibold text-foreground">{membershipError}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Only students who joined this course can view and participate in its chat.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 pb-2">
      {/* Exam Countdown Banner */}
      {courseExam && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Calendar className="h-4 w-4 shrink-0 text-primary" />
            <span className="font-bold text-foreground truncate">
              {courseExam.type || "Final Exam"}
            </span>
            <span className="text-muted-foreground">• {courseExam.date}</span>
          </div>
          {(() => {
            const d = daysUntilDate(courseExam.date);
            return (
              <span
                className={cn(
                  "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold",
                  d < 0
                    ? "bg-muted text-muted-foreground"
                    : d <= 7
                      ? "bg-red-500/15 text-red-600 dark:text-red-400"
                      : "bg-primary/15 text-primary",
                )}
              >
                {d < 0 ? `${Math.abs(d)}d ago` : d === 0 ? "Exam Today" : `${d}d left`}
              </span>
            );
          })()}
        </div>
      )}

      {/* Sub-tabs (General | Q&A) + Chapter Filter + Connection Status */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-card/80 p-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab("GENERAL")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition",
              subTab === "GENERAL"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            General
          </button>
          <button
            type="button"
            onClick={() => setSubTab("QUESTION")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition",
              subTab === "QUESTION"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <HelpCircle className="h-3.5 w-3.5" />
            Q&amp;A
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by chapter"
            value={selectedTopicId}
            onChange={(e) => setSelectedTopicId(e.target.value)}
            className="h-8 max-w-[200px] rounded-lg border border-border/70 bg-background px-2 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
          >
            <option value="all">All Chapters</option>
            {topicOptions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>

          {canModerate && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1 text-xs"
              onClick={openMutesModal}
            >
              <VolumeX className="h-3.5 w-3.5" />
              Mutes
            </Button>
          )}

          <span
            title={wsConnected ? "Live connected" : "Reconnecting..."}
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold",
              wsConnected
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                : "bg-amber-500/15 text-amber-600 dark:text-amber-400",
            )}
          >
            {wsConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            <span className="hidden sm:inline">{wsConnected ? "Live" : "Reconnecting"}</span>
          </span>
        </div>
      </div>

      {/* Main 2-column layout: Messages (left) + Pinned & Top Helpers (right, hidden on mobile) */}
      <div className="flex gap-4">
        <div className="flex min-w-0 flex-1 flex-col rounded-2xl border border-border/60 bg-card/70">
          {/* Message feed */}
          <div className="flex max-h-[58vh] min-h-[320px] flex-col gap-2.5 overflow-y-auto p-3 sm:p-4">
            {hasNext && (
              <div className="flex justify-center pb-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={loadingMore}
                  onClick={() => void loadMessages(page + 1, true)}
                  className="h-7 gap-1.5 text-xs text-muted-foreground"
                >
                  {loadingMore ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Load older messages
                </Button>
              </div>
            )}

            {loading ? (
              <div className="flex flex-1 items-center justify-center py-12 text-xs text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Loading chat...
              </div>
            ) : messages.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
                <MessageSquare className="mb-2 h-8 w-8 text-muted-foreground/50" />
                <p className="text-sm font-semibold text-foreground">
                  {subTab === "QUESTION" ? "No questions yet" : "No messages yet"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {subTab === "QUESTION"
                    ? "Ask a course question or mention @Genie for an instant answer from your materials."
                    : "Start a study discussion or type @Genie to ask about this course's chapters."}
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                if (msg.type === "BOT") {
                  return renderGenieCard(msg);
                }

                const isOwn = currentUserId !== null && msg.senderId === currentUserId;
                const hasThreadActivity =
                  subTab === "QUESTION" || msg.replyCount > 0 || GENIE_TRIGGER_RE.test(msg.content);

                return (
                  <div
                    key={msg.id}
                    data-message-id={msg.id}
                    className={cn(
                      "group rounded-xl border p-3 transition duration-300",
                      highlightedMessageId === msg.id
                        ? "border-primary bg-primary/10 ring-2 ring-primary/50"
                        : msg.pinned
                          ? "border-amber-500/40 bg-amber-500/5"
                          : "border-border/50 bg-background/80 hover:border-border",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="text-xs font-bold text-foreground">
                          {msg.senderName}
                        </span>
                        {msg.isCourseOwner && (
                          <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold text-primary">
                            Owner
                          </span>
                        )}
                        {msg.pinned && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                            <Pin className="h-2.5 w-2.5" /> Pinned
                          </span>
                        )}
                        {msg.topicId && msg.topicTitle && (
                          <button
                            type="button"
                            onClick={() => handleOpenTopicReview(msg.topicId!)}
                            className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary hover:bg-primary/20"
                            title="Open in Review Mode"
                          >
                            <BookOpen className="h-2.5 w-2.5" />
                            <span className="max-w-[160px] truncate">{msg.topicTitle}</span>
                          </button>
                        )}
                        <span className="text-[10px] text-muted-foreground">
                          {formatTime(msg.createdAt)}
                        </span>
                      </div>

                      {/* Message actions */}
                      <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                        {canModerate && (
                          <button
                            type="button"
                            onClick={() => void handleTogglePin(msg.id)}
                            title={msg.pinned ? "Unpin" : "Pin"}
                            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <Pin className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canModerate && !isOwn && msg.senderId != null && (
                          <button
                            type="button"
                            onClick={() => void handleMute(msg.senderId!, msg.senderName)}
                            title="Mute user for 60m"
                            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-amber-600"
                          >
                            <VolumeX className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {!isOwn && (
                          <button
                            type="button"
                            onClick={() => openReportModal(msg, "MESSAGE")}
                            title="Report message"
                            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-amber-600"
                          >
                            <Flag className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {(isOwn || canModerate) && (
                          <button
                            type="button"
                            onClick={() => void handleDelete(msg.id)}
                            title="Delete message"
                            className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="mt-1.5 whitespace-pre-wrap break-words text-sm text-foreground">
                      {msg.content}
                    </p>

                    {hasThreadActivity && (
                      <div className="mt-2 flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 gap-1.5 rounded-lg text-xs"
                          onClick={() => void openThread(msg.id)}
                        >
                          <MessageSquare className="h-3 w-3" />
                          {msg.replyCount > 0
                            ? `${msg.replyCount} ${msg.replyCount === 1 ? "Reply" : "Replies"}`
                            : GENIE_TRIGGER_RE.test(msg.content)
                              ? "View Genie Reply"
                              : "Open Thread"}
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Fixed Mobile-friendly Composer */}
          <form
            onSubmit={handleSend}
            className="relative sticky bottom-0 native:bottom-[var(--mobile-tabbar-total)] z-20 border-t border-border/60 bg-background/95 p-2.5 backdrop-blur sm:rounded-b-2xl sm:p-3"
          >
            {isMuted ? (
              <div className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  You are muted in this course chat
                  {mutedUntil ? ` until ${new Date(mutedUntil).toLocaleString()}` : ""}.
                </span>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {/* @Genie Autocomplete Popup */}
                {showMainAutocomplete && (
                  <div className="rounded-xl border border-indigo-500/35 bg-popover p-1.5 shadow-md">
                    <button
                      type="button"
                      onClick={() => {
                        setDraft((prev) => insertGenieAutocomplete(prev));
                        mainInputRef.current?.focus();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-indigo-500/10"
                    >
                      <img
                        src="/genie-mascot.webp"
                        alt="Genie"
                        className="h-6 w-6 rounded-full object-cover"
                      />
                      <div>
                        <div className="font-bold text-foreground">@Genie</div>
                        <div className="text-[11px] text-muted-foreground">
                          Ask the course AI grounded in your chapters &amp; files
                        </div>
                      </div>
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Tag chapter"
                    value={composerTopicId}
                    onChange={(e) => setComposerTopicId(e.target.value)}
                    className="h-8 max-w-[180px] rounded-lg border border-border/70 bg-background px-2 text-xs text-muted-foreground"
                  >
                    <option value="">No chapter tag</option>
                    {topicOptions.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>

                  <span
                    data-testid="genie-quota-badge"
                    className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-300"
                  >
                    <Sparkles className="h-2.5 w-2.5" />
                    @Genie: {genieRemainingToday}/{genieDailyLimit} left today
                  </span>

                  <span className="ml-auto text-[10px] text-muted-foreground">
                    {draft.length}/{MAX_MESSAGE_LENGTH}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <Input
                    ref={mainInputRef}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (showMainAutocomplete && e.key === "Tab") {
                        e.preventDefault();
                        setDraft((prev) => insertGenieAutocomplete(prev));
                      }
                    }}
                    maxLength={MAX_MESSAGE_LENGTH}
                    placeholder={
                      subTab === "QUESTION"
                        ? "Ask a question (type @Genie for AI help)..."
                        : "Message classmates or type @Genie..."
                    }
                    className="h-10 flex-1 rounded-xl text-sm"
                  />
                  <Button
                    type="submit"
                    disabled={sending || !draft.trim()}
                    className="h-10 shrink-0 gap-1.5 rounded-xl px-4"
                  >
                    {sending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    <span className="hidden sm:inline">Send</span>
                  </Button>
                </div>
              </div>
            )}
          </form>
        </div>

        {/* Right Column: Pinned Panel & Top Helpers (Hidden on mobile) */}
        <aside className="hidden w-72 shrink-0 flex-col gap-3 lg:flex">
          <div className="rounded-2xl border border-border/60 bg-card/80 p-3.5">
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-foreground">
              <Pin className="h-3.5 w-3.5 text-amber-500" />
              Pinned Messages
            </div>
            {pinnedMessages.length === 0 ? (
              <p className="text-xs text-muted-foreground">No pinned messages yet.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {pinnedMessages.map((pm) => (
                  <div
                    key={pm.id}
                    className="rounded-xl border border-border/50 bg-background/70 p-2.5 text-xs"
                  >
                    <div className="font-semibold text-foreground">{pm.senderName}</div>
                    <p className="mt-1 line-clamp-3 text-muted-foreground">{pm.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-border/60 bg-card/80 p-3.5">
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-foreground">
              <Award className="h-3.5 w-3.5 text-emerald-500" />
              Top Helpers
            </div>
            {topHelpers.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No accepted answers yet. Help classmates in Q&amp;A!
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {topHelpers.map((helper, idx) => (
                  <div
                    key={helper.studentId}
                    className="flex items-center justify-between rounded-xl border border-border/40 bg-background/70 px-2.5 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-bold text-primary">#{idx + 1}</span>
                      <span className="truncate font-semibold text-foreground">
                        {helper.displayName}
                      </span>
                    </div>
                    <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                      {helper.acceptedAnswers} ans
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Q&A / Genie Thread Drawer */}
      <Sheet open={activeThreadId !== null} onOpenChange={(open) => !open && setActiveThreadId(null)}>
        <SheetContent side="right" className="flex w-full flex-col sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>Thread</SheetTitle>
            <SheetDescription>Discuss, view Genie&apos;s response, or mark a classmate&apos;s best answer.</SheetDescription>
          </SheetHeader>

          {threadLoading ? (
            <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading thread...
            </div>
          ) : threadQuestion ? (
            <div className="mt-3 flex flex-1 flex-col gap-3 overflow-hidden">
              <div className="rounded-xl border border-primary/25 bg-primary/5 p-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-foreground">{threadQuestion.senderName}</span>
                  <span className="text-[10px] text-muted-foreground">
                    {formatTime(threadQuestion.createdAt)}
                  </span>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap text-sm text-foreground">
                  {threadQuestion.content}
                </p>
                {threadQuestion.topicId && threadQuestion.topicTitle && (
                  <button
                    type="button"
                    onClick={() => handleOpenTopicReview(threadQuestion.topicId!)}
                    className="mt-2 inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary"
                  >
                    <BookOpen className="h-3 w-3" />
                    {threadQuestion.topicTitle}
                  </button>
                )}
              </div>

              <div className="flex-1 space-y-2 overflow-y-auto pr-1">
                {threadReplies.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No replies yet. Be the first to help or ask @Genie!
                  </p>
                ) : (
                  threadReplies.map((reply) => {
                    if (reply.type === "BOT") {
                      return renderGenieCard(reply);
                    }

                    const canMarkAnswer =
                      canModerate ||
                      (currentUserId !== null && threadQuestion.senderId === currentUserId);
                    const isOwnReply = currentUserId !== null && reply.senderId === currentUserId;
                    return (
                      <div
                        key={reply.id}
                        className={cn(
                          "rounded-xl border p-3 text-sm",
                          reply.isAnswer
                            ? "border-emerald-500/50 bg-emerald-500/10"
                            : "border-border/60 bg-card",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-foreground">{reply.senderName}</span>
                            {reply.isAnswer && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="h-3 w-3" /> Best Answer
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-muted-foreground">
                            {formatTime(reply.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1.5 whitespace-pre-wrap text-foreground">{reply.content}</p>
                        <div className="mt-2 flex items-center gap-2">
                          {canMarkAnswer && (
                            <Button
                              type="button"
                              size="sm"
                              variant={reply.isAnswer ? "secondary" : "outline"}
                              className="h-7 gap-1 text-[11px]"
                              onClick={() => void handleToggleBestAnswer(reply.id)}
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              {reply.isAnswer ? "Unmark Best Answer" : "Mark Best Answer"}
                            </Button>
                          )}
                          {(isOwnReply || canModerate) && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-[11px] text-muted-foreground hover:text-destructive"
                              onClick={() => void handleDelete(reply.id)}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {!isMuted && (
                <form onSubmit={handleSendReply} className="relative flex flex-col gap-1.5 border-t pt-3">
                  {showReplyAutocomplete && (
                    <div className="rounded-xl border border-indigo-500/35 bg-popover p-1 shadow-sm">
                      <button
                        type="button"
                        onClick={() => setReplyDraft((prev) => insertGenieAutocomplete(prev))}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs hover:bg-indigo-500/10"
                      >
                        <img
                          src="/genie-mascot.webp"
                          alt="Genie"
                          className="h-5 w-5 rounded-full object-cover"
                        />
                        <span className="font-bold">@Genie</span>
                        <span className="text-[11px] text-muted-foreground">Ask course AI</span>
                      </button>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <Input
                      value={replyDraft}
                      onChange={(e) => setReplyDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (showReplyAutocomplete && e.key === "Tab") {
                          e.preventDefault();
                          setReplyDraft((prev) => insertGenieAutocomplete(prev));
                        }
                      }}
                      maxLength={MAX_MESSAGE_LENGTH}
                      placeholder="Write a reply (or type @Genie)..."
                      className="h-9 flex-1 text-sm"
                    />
                    <Button type="submit" size="sm" disabled={replySending || !replyDraft.trim()}>
                      {replySending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Reply"}
                    </Button>
                  </div>
                </form>
              )}
            </div>
          ) : null}
        </SheetContent>
      </Sheet>

      {/* Report Message / Wrong Genie Answer Dialog */}
      <Dialog open={reportTarget !== null} onOpenChange={(open) => !open && setReportTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {reportMode === "WRONG_GENIE" ? "Report Wrong Genie Answer" : "Report Message"}
            </DialogTitle>
            <DialogDescription>
              {reportMode === "WRONG_GENIE"
                ? "Flag this AI answer so moderators can review it against the course material."
                : "Flag this message for review by course moderators."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
            >
              {reportMode === "WRONG_GENIE" ? (
                <>
                  <option value="Inaccurate or off-material answer">Inaccurate or off-material answer</option>
                  <option value="Wrong chapter citation">Wrong chapter citation</option>
                  <option value="Gave direct exam answer">Gave direct exam answer</option>
                  <option value="Other">Other</option>
                </>
              ) : (
                <>
                  <option value="Spam or off-topic">Spam or off-topic</option>
                  <option value="Harassment or abuse">Harassment or abuse</option>
                  <option value="Academic dishonesty">Academic dishonesty</option>
                  <option value="Other">Other</option>
                </>
              )}
            </select>
            <Input
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Optional details..."
              maxLength={500}
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setReportTarget(null)}>
              Cancel
            </Button>
            <Button onClick={() => void handleSubmitReport()} disabled={reporting}>
              {reporting ? "Submitting..." : "Submit Report"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Muted Users Dialog */}
      <Dialog open={mutesOpen} onOpenChange={setMutesOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Muted Students</DialogTitle>
            <DialogDescription>
              Students currently muted in this course chat.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-64 space-y-2 overflow-y-auto py-2">
            {mutedList.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                No students are currently muted.
              </p>
            ) : (
              mutedList.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-xl border p-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-foreground">{m.studentName}</div>
                    {m.mutedUntil && (
                      <div className="text-[10px] text-muted-foreground">
                        Until {new Date(m.mutedUntil).toLocaleString()}
                      </div>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 text-xs"
                    onClick={() => void handleUnmute(m.studentId)}
                  >
                    <X className="h-3 w-3" /> Unmute
                  </Button>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
