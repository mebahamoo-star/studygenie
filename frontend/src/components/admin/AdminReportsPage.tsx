import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileWarning,
  MessageSquareWarning,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  VolumeX,
  XCircle,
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
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { adminService, authService } from "@/lib/api/services";
import type { AdminChatReportDto, AdminReportDto } from "@/lib/api/types";
import { AUTH_ME_STALE_TIME_MS, CURRENT_USER_QUERY_KEY, useApp } from "@/lib/app-state";
import { cn } from "@/lib/utils";

type ReportTab = "courses" | "chat" | "genie";

const STATUS_BADGE: Record<string, string> = {
  PENDING: "bg-amber-500/15 text-amber-600 border-amber-500/30 dark:text-amber-400",
  IN_REVIEW: "bg-sky-500/15 text-sky-600 border-sky-500/30 dark:text-sky-400",
  RESOLVED: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30 dark:text-emerald-400",
  REJECTED: "bg-rose-500/15 text-rose-600 border-rose-500/30 dark:text-rose-400",
};

export default function AdminReportsPage() {
  const { lang, user } = useApp();
  const queryClient = useQueryClient();

  const { data: verifiedUser } = useQuery({
    queryKey: CURRENT_USER_QUERY_KEY,
    queryFn: () => authService.getMe(),
    staleTime: AUTH_ME_STALE_TIME_MS,
  });

  const activeRole = verifiedUser?.role ?? user?.role;
  const isAdmin = activeRole === "ADMIN";

  const [activeTab, setActiveTab] = useState<ReportTab>("courses");
  const [page, setPage] = useState(0);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [reasonFilter, setReasonFilter] = useState<string>("");
  const [searchInput, setSearchInput] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [selectedReport, setSelectedReport] = useState<AdminReportDto | null>(null);
  const [selectedMessageReport, setSelectedMessageReport] = useState<AdminChatReportDto | null>(null);
  const [adminNote, setAdminNote] = useState<string>("");

  const [editingTopicId, setEditingTopicId] = useState<number | null>(null);
  const [editingTopicTitle, setEditingTopicTitle] = useState<string>("");
  const [editingTopicWeek, setEditingTopicWeek] = useState<string>("");

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmMuteOpen, setConfirmMuteOpen] = useState(false);
  const [muteDuration, setMuteDuration] = useState<string>("1440");
  const [muteReason, setMuteReason] = useState<string>("");

  const { data: counts } = useQuery({
    queryKey: ["admin", "report-counts"],
    queryFn: () => adminService.getReportCounts(),
    staleTime: 15_000,
  });

  const courseReportsQuery = useQuery({
    queryKey: [
      "admin",
      "reports",
      { page, size: 15, status: statusFilter, reason: reasonFilter, search: searchQuery },
    ],
    queryFn: () =>
      adminService.getReports({
        page,
        size: 15,
        status: statusFilter || undefined,
        reason: reasonFilter || undefined,
        search: searchQuery || undefined,
      }),
    enabled: activeTab === "courses",
    staleTime: 15_000,
  });

  const chatReportsQuery = useQuery({
    queryKey: [
      "admin",
      "chat-reports",
      { page, size: 15, status: statusFilter, reason: reasonFilter, search: searchQuery },
    ],
    queryFn: () =>
      adminService.getChatReports({
        page,
        size: 15,
        status: statusFilter || undefined,
        reason: reasonFilter || undefined,
        search: searchQuery || undefined,
      }),
    enabled: activeTab === "chat",
    staleTime: 15_000,
  });

  const genieReportsQuery = useQuery({
    queryKey: [
      "admin",
      "genie-reports",
      { page, size: 15, status: statusFilter, reason: reasonFilter, search: searchQuery },
    ],
    queryFn: () =>
      adminService.getGenieReports({
        page,
        size: 15,
        status: statusFilter || undefined,
        reason: reasonFilter || undefined,
        search: searchQuery || undefined,
      }),
    enabled: activeTab === "genie",
    staleTime: 15_000,
  });

  const { data: courseDetails, isLoading: isLoadingCourse } = useQuery({
    queryKey: ["admin", "course-detail", selectedReport?.courseId],
    queryFn: () => adminService.getCourseById(selectedReport!.courseId!),
    enabled: Boolean(selectedReport?.courseId && isAdmin),
    staleTime: 15_000,
  });

  const invalidateAllReportQueries = () => {
    queryClient.invalidateQueries({ queryKey: ["admin", "reports"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "chat-reports"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "genie-reports"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "report-counts"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "overview"] });
  };

  const updateReportMutation = useMutation({
    mutationFn: ({
      reportId,
      status,
      note,
    }: {
      reportId: number;
      status: "PENDING" | "IN_REVIEW" | "RESOLVED" | "REJECTED";
      note: string;
    }) => adminService.updateReport(reportId, { status, adminNote: note }),
    onSuccess: (updated) => {
      toast.success(`Report marked as ${updated.status}`);
      setSelectedReport(updated);
      invalidateAllReportQueries();
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to update report");
    },
  });

  const updateMessageReportMutation = useMutation({
    mutationFn: ({
      reportId,
      type,
      status,
      note,
    }: {
      reportId: number;
      type: "chat" | "genie";
      status: "PENDING" | "IN_REVIEW" | "RESOLVED" | "REJECTED";
      note: string;
    }) =>
      type === "chat"
        ? adminService.updateChatReport(reportId, { status, adminNote: note })
        : adminService.updateGenieReport(reportId, { status, adminNote: note }),
    onSuccess: (updated) => {
      toast.success(`Report marked as ${updated.status}`);
      setSelectedMessageReport(updated);
      invalidateAllReportQueries();
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to update report");
    },
  });

  const deleteMessageMutation = useMutation({
    mutationFn: (reportId: number) => adminService.deleteReportedChatMessage(reportId),
    onSuccess: (updated) => {
      toast.success(
        lang === "ar" ? "تم حذف الرسالة بنجاح" : "Reported message deleted",
      );
      setSelectedMessageReport(updated);
      setConfirmDeleteOpen(false);
      invalidateAllReportQueries();
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to delete reported message");
    },
  });

  const muteAuthorMutation = useMutation({
    mutationFn: ({
      reportId,
      durationMinutes,
      reason,
    }: {
      reportId: number;
      durationMinutes?: number;
      reason?: string;
    }) => adminService.muteReportedChatAuthor(reportId, { durationMinutes, reason }),
    onSuccess: (updated) => {
      toast.success(
        lang === "ar" ? "تم كتم صاحب الرسالة بنجاح" : "Author muted in course chat",
      );
      setSelectedMessageReport(updated);
      setConfirmMuteOpen(false);
      setMuteReason("");
      invalidateAllReportQueries();
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to mute author");
    },
  });

  const reanalyzeMutation = useMutation({
    mutationFn: (courseId: number) => adminService.reanalyzeCourse(courseId),
    onSuccess: () => {
      toast.success("Course re-analysis started");
      if (selectedReport?.courseId) {
        queryClient.invalidateQueries({
          queryKey: ["admin", "course-detail", selectedReport.courseId],
        });
      }
    },
    onError: (err: Error) => {
      toast.error(err.message || "Could not trigger re-analysis");
    },
  });

  const updateTopicMutation = useMutation({
    mutationFn: ({
      courseId,
      topicId,
      title,
      weekNumber,
    }: {
      courseId: number;
      topicId: number;
      title: string;
      weekNumber?: number;
    }) => adminService.updateCourseTopic(courseId, topicId, { title, weekNumber }),
    onSuccess: () => {
      toast.success("Topic updated");
      setEditingTopicId(null);
      if (selectedReport?.courseId) {
        queryClient.invalidateQueries({
          queryKey: ["admin", "course-detail", selectedReport.courseId],
        });
      }
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to update topic");
    },
  });

  const deleteTopicMutation = useMutation({
    mutationFn: ({ courseId, topicId }: { courseId: number; topicId: number }) =>
      adminService.deleteCourseTopic(courseId, topicId),
    onSuccess: () => {
      toast.success("Topic deleted");
      if (selectedReport?.courseId) {
        queryClient.invalidateQueries({
          queryKey: ["admin", "course-detail", selectedReport.courseId],
        });
      }
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to delete topic");
    },
  });

  const handleTabChange = (tab: ReportTab) => {
    setActiveTab(tab);
    setPage(0);
    setSelectedReport(null);
    setSelectedMessageReport(null);
  };

  const openCourseDrawer = (report: AdminReportDto) => {
    setSelectedReport(report);
    setSelectedMessageReport(null);
    setAdminNote(report.adminNote || "");
    setEditingTopicId(null);
  };

  const openMessageDrawer = (report: AdminChatReportDto) => {
    setSelectedMessageReport(report);
    setSelectedReport(null);
    setAdminNote(report.adminNote || "");
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(0);
    setSearchQuery(searchInput.trim());
  };

  const activeMessageQuery = activeTab === "chat" ? chatReportsQuery : genieReportsQuery;
  const activePageData =
    activeTab === "courses" ? courseReportsQuery.data : activeMessageQuery.data;
  const isLoadingList =
    activeTab === "courses" ? courseReportsQuery.isLoading : activeMessageQuery.isLoading;
  const isErrorList =
    activeTab === "courses" ? courseReportsQuery.isError : activeMessageQuery.isError;
  const isFetchingList =
    activeTab === "courses" ? courseReportsQuery.isFetching : activeMessageQuery.isFetching;

  const tabs: Array<{
    id: ReportTab;
    label: string;
    ar: string;
    icon: typeof FileWarning;
    openCount: number;
  }> = [
    {
      id: "courses",
      label: "Courses",
      ar: "المواد",
      icon: FileWarning,
      openCount: counts?.openCourseReports ?? 0,
    },
    {
      id: "chat",
      label: "Chat messages",
      ar: "رسائل الدردشة",
      icon: MessageSquareWarning,
      openCount: counts?.openChatReports ?? 0,
    },
    {
      id: "genie",
      label: "Genie answers",
      ar: "إجابات الجني",
      icon: Bot,
      openCount: counts?.openGenieReports ?? 0,
    },
  ];

  return (
    <div className="space-y-6" data-testid="admin-reports-page">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold md:text-3xl">
            {lang === "ar" ? "صندوق البلاغات" : "Reports Inbox"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {lang === "ar"
              ? "مراجعة بلاغات المواد، رسائل الدردشة، وإجابات الجني واتخاذ الإجراءات المناسبة."
              : "Review and resolve student reports across courses, chat messages, and Genie answers."}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Report categories"
        className="flex flex-wrap gap-2 border-b border-border pb-3"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`reports-tab-${tab.id}`}
              onClick={() => handleTabChange(tab.id)}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition-all",
                isActive
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{lang === "ar" ? tab.ar : tab.label}</span>
              <span
                data-testid={`reports-tab-badge-${tab.id}`}
                className={cn(
                  "inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-extrabold",
                  isActive
                    ? "bg-white/20 text-white"
                    : tab.openCount > 0
                      ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                      : "bg-muted text-muted-foreground",
                )}
              >
                {tab.openCount}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filters bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft">
        <form
          onSubmit={handleSearchSubmit}
          className="flex min-w-[240px] flex-1 items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={
                activeTab === "courses"
                  ? lang === "ar"
                    ? "بحث برمز المادة، السبب، أو الوصف..."
                    : "Search course, reason, or description..."
                  : lang === "ar"
                    ? "بحث بمحتوى الرسالة، الكاتب، أو السبب..."
                    : "Search message content, author, course, or reason..."
              }
              className="pl-9"
            />
          </div>
          <Button type="submit" variant="secondary" size="sm">
            {lang === "ar" ? "بحث" : "Search"}
          </Button>
        </form>

        <select
          aria-label="Filter by report status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(0);
          }}
          className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-semibold text-foreground"
        >
          <option value="">{lang === "ar" ? "كل الحالات" : "All Statuses"}</option>
          <option value="PENDING">PENDING</option>
          <option value="IN_REVIEW">IN_REVIEW</option>
          <option value="RESOLVED">RESOLVED</option>
          <option value="REJECTED">REJECTED</option>
        </select>

        <Input
          value={reasonFilter}
          onChange={(e) => {
            setReasonFilter(e.target.value);
            setPage(0);
          }}
          placeholder={lang === "ar" ? "تصفية بالسبب..." : "Filter reason..."}
          className="h-9 w-44 text-xs"
        />
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
        {isLoadingList ? (
          <div className="space-y-3 p-6">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full rounded-xl" />
            ))}
          </div>
        ) : isErrorList || !activePageData ? (
          <div className="p-8 text-center text-sm text-destructive">
            {lang === "ar" ? "تعذر تحميل البلاغات." : "Failed to load reports."}
          </div>
        ) : activePageData.items.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 p-12 text-center">
            <FileWarning className="h-10 w-10 text-muted-foreground/50" />
            <p className="text-base font-bold">
              {lang === "ar" ? "لا توجد بلاغات مطابقة" : "No reports match your filters"}
            </p>
            <p className="text-xs text-muted-foreground">
              {lang === "ar"
                ? "جميع البلاغات في هذا القسم تمت معالجتها أو لا توجد نتائج."
                : "All reports in this category are clear or no items matched."}
            </p>
          </div>
        ) : activeTab === "courses" ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-xs font-bold uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Course</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Reporter</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(courseReportsQuery.data?.items ?? []).map((r) => (
                  <tr key={r.id} className="transition hover:bg-muted/30">
                    <td className="px-4 py-3.5">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold",
                          STATUS_BADGE[r.status] || "bg-muted text-foreground",
                        )}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-bold text-foreground">
                        {r.courseCode ? `${r.courseCode} — ` : ""}
                        {r.courseName || "Course"}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {r.universityName || "General Catalog"}
                      </div>
                    </td>
                    <td className="max-w-xs px-4 py-3.5">
                      <div className="font-semibold text-foreground">{r.reason}</div>
                      {(r.details || r.description) && (
                        <div className="truncate text-xs text-muted-foreground">
                          {r.details || r.description}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <div className="font-semibold text-foreground">
                        {r.studentName || r.reportedBy || "Student"}
                      </div>
                      <div className="text-muted-foreground">
                        {r.studentEmail ||
                          (r.reportedBy && r.reportedBy.includes("@") ? r.reportedBy : "—")}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-muted-foreground">
                      {r.createdAt ? new Date(r.createdAt).toLocaleDateString() : "—"}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openCourseDrawer(r)}
                        className="rounded-xl text-xs font-bold"
                      >
                        {lang === "ar" ? "فحص ومعالجة" : "Inspect"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-xs font-bold uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Message & Author</th>
                  <th className="px-4 py-3">Course</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Reporter</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(activeMessageQuery.data?.items ?? []).map((r) => (
                  <tr key={r.id} className="transition hover:bg-muted/30">
                    <td className="px-4 py-3.5">
                      <div className="flex flex-col items-start gap-1">
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold",
                            STATUS_BADGE[r.status] || "bg-muted text-foreground",
                          )}
                        >
                          {r.status}
                        </span>
                        {r.reportCount > 1 && (
                          <span className="inline-flex items-center rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">
                            {r.reportCount} reports
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="max-w-sm px-4 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-foreground">
                          {r.messageAuthorName || (activeTab === "genie" ? "Genie" : "Student")}
                        </span>
                        {r.messageDeleted && (
                          <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold text-rose-600 dark:text-rose-400">
                            Deleted
                          </span>
                        )}
                        {r.authorMuted && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                            Muted
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                        {r.messageContentSnapshot || "(No message snapshot available)"}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs font-semibold text-foreground">
                      {r.courseName || `Course #${r.courseId}`}
                    </td>
                    <td className="max-w-xs px-4 py-3.5">
                      <div className="font-semibold text-foreground">{r.reason}</div>
                      {r.details && (
                        <div className="truncate text-xs text-muted-foreground">{r.details}</div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <div className="font-semibold text-foreground">
                        {r.reporterName || "Student"}
                      </div>
                      <div className="text-muted-foreground">{r.reporterEmail || "—"}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-muted-foreground">
                      {r.createdAt ? new Date(r.createdAt).toLocaleDateString() : "—"}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openMessageDrawer(r)}
                        className="rounded-xl text-xs font-bold"
                      >
                        {lang === "ar" ? "فحص ومعالجة" : "Inspect"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {activePageData && activePageData.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
            <span>
              Page {activePageData.page + 1} of {activePageData.totalPages} (
              {activePageData.totalElements} total)
              {isFetchingList ? " · Updating..." : ""}
            </span>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!activePageData.hasNext}
                onClick={() => setPage((p) => p + 1)}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Course Report Detail Drawer / Modal */}
      <Dialog
        open={Boolean(selectedReport)}
        onOpenChange={(open) => {
          if (!open) setSelectedReport(null);
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          {selectedReport && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-lg font-bold">
                  <FileWarning className="h-5 w-5 text-primary" />
                  <span>
                    Report: {selectedReport.courseCode ? `${selectedReport.courseCode} — ` : ""}
                    {selectedReport.courseName}
                  </span>
                </DialogTitle>
                <DialogDescription>
                  Submitted by{" "}
                  <span className="font-semibold text-foreground">
                    {selectedReport.studentName || selectedReport.reportedBy || "Student"}
                  </span>
                  {(selectedReport.studentEmail ||
                    (selectedReport.reportedBy && selectedReport.reportedBy.includes("@"))) && (
                    <span className="text-muted-foreground">
                      {" "}
                      ({selectedReport.studentEmail || selectedReport.reportedBy})
                    </span>
                  )}{" "}
                  · Status:{" "}
                  <span className="font-bold text-foreground">{selectedReport.status}</span>
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-5 pt-2">
                <div className="rounded-xl border border-border bg-muted/30 p-4 text-sm">
                  <div className="text-xs font-bold uppercase text-muted-foreground">
                    Reason: {selectedReport.reason}
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-foreground">
                    {selectedReport.details ||
                      selectedReport.description ||
                      "No additional description provided."}
                  </p>
                  {(selectedReport.resolvedBy || selectedReport.resolvedByEmail) && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Last updated by {selectedReport.resolvedByName || selectedReport.resolvedBy}
                      {selectedReport.resolvedByEmail &&
                      selectedReport.resolvedByName !== selectedReport.resolvedByEmail
                        ? ` (${selectedReport.resolvedByEmail})`
                        : ""}
                    </p>
                  )}
                </div>

                {/* Quick Course Actions */}
                {selectedReport.courseId && (
                  <div className="space-y-3 rounded-xl border border-border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Course Quick Actions
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {isAdmin && (
                          <Button
                            size="sm"
                            variant="outline"
                            asChild
                            className="gap-1.5 rounded-xl text-xs"
                          >
                            <Link to="/admin/courses">
                              <ExternalLink className="h-3.5 w-3.5" />
                              Open in Courses Manager
                            </Link>
                          </Button>
                        )}
                        {isAdmin && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={reanalyzeMutation.isPending}
                            onClick={() => reanalyzeMutation.mutate(selectedReport.courseId!)}
                            className="gap-1.5 rounded-xl text-xs"
                          >
                            <Sparkles className="h-3.5 w-3.5 text-gold" />
                            {reanalyzeMutation.isPending ? "Starting..." : "Re-analyze Course"}
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Topic inspection & quick edit/delete for Admins */}
                    {isAdmin && (
                      <div className="mt-2 space-y-2">
                        <p className="text-xs font-semibold text-muted-foreground">
                          Course Topics ({courseDetails?.topics?.length ?? 0})
                        </p>
                        {isLoadingCourse ? (
                          <Skeleton className="h-20 w-full rounded-xl" />
                        ) : courseDetails?.topics && courseDetails.topics.length > 0 ? (
                          <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                            {courseDetails.topics.map((t) => (
                              <div
                                key={t.id}
                                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs"
                              >
                                {editingTopicId === t.id ? (
                                  <div className="flex flex-1 items-center gap-2">
                                    <Input
                                      value={editingTopicWeek}
                                      onChange={(e) => setEditingTopicWeek(e.target.value)}
                                      placeholder="Wk"
                                      className="h-7 w-14 text-xs"
                                    />
                                    <Input
                                      value={editingTopicTitle}
                                      onChange={(e) => setEditingTopicTitle(e.target.value)}
                                      className="h-7 flex-1 text-xs"
                                    />
                                    <Button
                                      size="sm"
                                      className="h-7 px-2 text-xs"
                                      onClick={() =>
                                        updateTopicMutation.mutate({
                                          courseId: selectedReport.courseId!,
                                          topicId: t.id,
                                          title: editingTopicTitle,
                                          weekNumber: editingTopicWeek
                                            ? Number(editingTopicWeek)
                                            : undefined,
                                        })
                                      }
                                    >
                                      Save
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 px-2 text-xs"
                                      onClick={() => setEditingTopicId(null)}
                                    >
                                      Cancel
                                    </Button>
                                  </div>
                                ) : (
                                  <>
                                    <div>
                                      <span className="font-bold text-primary">
                                        W{t.orderIndex ?? t.weekNumber ?? "—"}:
                                      </span>{" "}
                                      <span className="font-medium">
                                        {t.chapterTitle || t.title || t.name || "Untitled Topic"}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        className="h-7 px-2 text-xs"
                                        onClick={() => {
                                          setEditingTopicId(t.id);
                                          setEditingTopicTitle(
                                            t.chapterTitle || t.title || t.name || "",
                                          );
                                          const wk = t.orderIndex ?? t.weekNumber;
                                          setEditingTopicWeek(wk != null ? String(wk) : "");
                                        }}
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                                        onClick={() => {
                                          const topicTitle =
                                            t.chapterTitle || t.title || t.name || "this topic";
                                          if (
                                            window.confirm(
                                              `Are you sure you want to delete topic "${topicTitle}"?`,
                                            )
                                          ) {
                                            deleteTopicMutation.mutate({
                                              courseId: selectedReport.courseId!,
                                              topicId: t.id,
                                            });
                                          }
                                        }}
                                      >
                                        <Trash2 className="h-3 w-3" />
                                        Delete
                                      </Button>
                                    </div>
                                  </>
                                )}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            No extracted topics on this course.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Resolution Note & Status Actions */}
                <div className="space-y-3">
                  <Label htmlFor="admin-note-input">Admin Resolution Note</Label>
                  <Textarea
                    id="admin-note-input"
                    value={adminNote}
                    onChange={(e) => setAdminNote(e.target.value)}
                    placeholder="Document what action was taken or why this report was resolved/rejected..."
                    rows={3}
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={updateReportMutation.isPending}
                      onClick={() =>
                        updateReportMutation.mutate({
                          reportId: selectedReport.id,
                          status: "IN_REVIEW",
                          note: adminNote,
                        })
                      }
                      className="gap-1.5 rounded-xl"
                    >
                      <Clock className="h-4 w-4 text-sky-500" />
                      Mark In Review
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={updateReportMutation.isPending}
                      onClick={() =>
                        updateReportMutation.mutate({
                          reportId: selectedReport.id,
                          status: "REJECTED",
                          note: adminNote,
                        })
                      }
                      className="gap-1.5 rounded-xl border-rose-500/30 text-rose-600 hover:bg-rose-500/10"
                    >
                      <XCircle className="h-4 w-4" />
                      Reject Report
                    </Button>
                    <Button
                      size="sm"
                      disabled={updateReportMutation.isPending}
                      onClick={() =>
                        updateReportMutation.mutate({
                          reportId: selectedReport.id,
                          status: "RESOLVED",
                          note: adminNote,
                        })
                      }
                      className="gap-1.5 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Resolve Report
                    </Button>
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Chat / Genie Message Report Detail Drawer / Modal */}
      <Dialog
        open={Boolean(selectedMessageReport)}
        onOpenChange={(open) => {
          if (!open) setSelectedMessageReport(null);
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          {selectedMessageReport && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-lg font-bold">
                  {selectedMessageReport.reportType === "GENIE" ? (
                    <Bot className="h-5 w-5 text-primary" />
                  ) : (
                    <MessageSquareWarning className="h-5 w-5 text-primary" />
                  )}
                  <span>
                    {selectedMessageReport.reportType === "GENIE"
                      ? "Genie Answer Report"
                      : "Chat Message Report"}
                    {" — "}
                    {selectedMessageReport.courseName || `Course #${selectedMessageReport.courseId}`}
                  </span>
                </DialogTitle>
                <DialogDescription>
                  Reported by{" "}
                  <span className="font-semibold text-foreground">
                    {selectedMessageReport.reporterName || "Student"}
                  </span>
                  {selectedMessageReport.reporterEmail && (
                    <span className="text-muted-foreground">
                      {" "}
                      ({selectedMessageReport.reporterEmail})
                    </span>
                  )}
                  {selectedMessageReport.reportCount > 1 && (
                    <span className="ml-1 font-bold text-primary">
                      · {selectedMessageReport.reportCount} total reports on this message
                    </span>
                  )}{" "}
                  · Status:{" "}
                  <span className="font-bold text-foreground">{selectedMessageReport.status}</span>
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-5 pt-2">
                {/* Message Snapshot Evidence */}
                <div className="rounded-xl border border-border bg-card p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      Message Author:{" "}
                      <strong className="text-foreground">
                        {selectedMessageReport.messageAuthorName || "Unknown"}
                      </strong>
                    </span>
                    <div className="flex items-center gap-2">
                      {selectedMessageReport.messageDeleted && (
                        <span className="rounded bg-rose-500/15 px-2 py-0.5 text-[11px] font-bold text-rose-600 dark:text-rose-400">
                          Message Soft-Deleted
                        </span>
                      )}
                      {selectedMessageReport.authorMuted && (
                        <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-600 dark:text-amber-400">
                          Author Muted
                        </span>
                      )}
                      {selectedMessageReport.messageCreatedAt && (
                        <span>
                          {new Date(selectedMessageReport.messageCreatedAt).toLocaleString()}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 rounded-lg border border-border/70 bg-muted/40 p-3 whitespace-pre-wrap text-foreground">
                    {selectedMessageReport.messageContentSnapshot ||
                      "(No message snapshot captured)"}
                  </div>
                </div>

                {/* Report Reason & Details */}
                <div className="rounded-xl border border-border bg-muted/30 p-4 text-sm">
                  <div className="text-xs font-bold uppercase text-muted-foreground">
                    Reason: {selectedMessageReport.reason}
                  </div>
                  {selectedMessageReport.reasons && selectedMessageReport.reasons.length > 1 && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      All reported reasons: {selectedMessageReport.reasons.join(", ")}
                    </div>
                  )}
                  <p className="mt-1.5 whitespace-pre-wrap text-foreground">
                    {selectedMessageReport.details || "No additional details provided."}
                  </p>
                  {selectedMessageReport.resolvedBy && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Last updated by {selectedMessageReport.resolvedBy}
                    </p>
                  )}
                </div>

                {/* Moderation Actions (Chat messages only) */}
                {selectedMessageReport.reportType === "CHAT" && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Chat Moderation Actions
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={
                          selectedMessageReport.messageDeleted || deleteMessageMutation.isPending
                        }
                        onClick={() => setConfirmDeleteOpen(true)}
                        data-testid="chat-report-delete-message-btn"
                        className="gap-1.5 rounded-xl text-xs"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {selectedMessageReport.messageDeleted
                          ? "Message Deleted"
                          : "Delete Message"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={
                          !selectedMessageReport.messageAuthorId ||
                          selectedMessageReport.authorMuted ||
                          muteAuthorMutation.isPending
                        }
                        onClick={() => setConfirmMuteOpen(true)}
                        data-testid="chat-report-mute-author-btn"
                        className="gap-1.5 rounded-xl border-amber-500/40 text-amber-600 hover:bg-amber-500/10 dark:text-amber-400 text-xs"
                      >
                        <VolumeX className="h-3.5 w-3.5" />
                        {selectedMessageReport.authorMuted ? "Author Muted" : "Mute Author"}
                      </Button>
                    </div>
                  </div>
                )}

                {/* Resolution Note & Status Actions */}
                <div className="space-y-3">
                  <Label htmlFor="msg-admin-note-input">Admin Resolution Note</Label>
                  <Textarea
                    id="msg-admin-note-input"
                    value={adminNote}
                    onChange={(e) => setAdminNote(e.target.value)}
                    placeholder="Document what action was taken or why this report was resolved/rejected..."
                    rows={3}
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={updateMessageReportMutation.isPending}
                      onClick={() =>
                        updateMessageReportMutation.mutate({
                          reportId: selectedMessageReport.id,
                          type: selectedMessageReport.reportType === "GENIE" ? "genie" : "chat",
                          status: "IN_REVIEW",
                          note: adminNote,
                        })
                      }
                      className="gap-1.5 rounded-xl"
                    >
                      <Clock className="h-4 w-4 text-sky-500" />
                      Mark In Review
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={updateMessageReportMutation.isPending}
                      onClick={() =>
                        updateMessageReportMutation.mutate({
                          reportId: selectedMessageReport.id,
                          type: selectedMessageReport.reportType === "GENIE" ? "genie" : "chat",
                          status: "REJECTED",
                          note: adminNote,
                        })
                      }
                      className="gap-1.5 rounded-xl border-rose-500/30 text-rose-600 hover:bg-rose-500/10"
                    >
                      <XCircle className="h-4 w-4" />
                      Reject Report
                    </Button>
                    <Button
                      size="sm"
                      disabled={updateMessageReportMutation.isPending}
                      onClick={() =>
                        updateMessageReportMutation.mutate({
                          reportId: selectedMessageReport.id,
                          type: selectedMessageReport.reportType === "GENIE" ? "genie" : "chat",
                          status: "RESOLVED",
                          note: adminNote,
                        })
                      }
                      className="gap-1.5 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Resolve Report
                    </Button>
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirmation Dialog: Soft-delete reported chat message */}
      <Dialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Reported Message?</DialogTitle>
            <DialogDescription>
              This will soft-delete the message from the course chat. The evidence snapshot in this
              report will remain visible for auditing.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setConfirmDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMessageMutation.isPending || !selectedMessageReport}
              onClick={() =>
                selectedMessageReport && deleteMessageMutation.mutate(selectedMessageReport.id)
              }
            >
              {deleteMessageMutation.isPending ? "Deleting..." : "Confirm Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmation Dialog: Mute reported message author */}
      <Dialog open={confirmMuteOpen} onOpenChange={setConfirmMuteOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Mute {selectedMessageReport?.messageAuthorName || "Author"}?
            </DialogTitle>
            <DialogDescription>
              The student will be prevented from posting in this course chat for the selected
              duration.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="mute-duration-select">Mute Duration</Label>
              <select
                id="mute-duration-select"
                value={muteDuration}
                onChange={(e) => setMuteDuration(e.target.value)}
                className="h-9 w-full rounded-xl border border-input bg-background px-3 text-xs font-semibold text-foreground"
              >
                <option value="60">1 hour</option>
                <option value="1440">24 hours</option>
                <option value="10080">7 days</option>
                <option value="">Permanent (until unmuted)</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mute-reason-input">Reason (optional)</Label>
              <Input
                id="mute-reason-input"
                value={muteReason}
                onChange={(e) => setMuteReason(e.target.value)}
                placeholder="Violation of course chat guidelines"
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setConfirmMuteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={muteAuthorMutation.isPending || !selectedMessageReport}
              onClick={() =>
                selectedMessageReport &&
                muteAuthorMutation.mutate({
                  reportId: selectedMessageReport.id,
                  durationMinutes: muteDuration ? Number(muteDuration) : undefined,
                  reason: muteReason.trim() || undefined,
                })
              }
            >
              {muteAuthorMutation.isPending ? "Muting..." : "Confirm Mute"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
