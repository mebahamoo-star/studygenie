import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Check,
  Edit3,
  Eye,
  EyeOff,
  Loader2,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Star,
  Table2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { browseService } from "@/lib/api/services";
import type {
  CheatSheetItem,
  CheatSheetRowDto,
  CheatSheetSelfRating,
  CheatSheetType,
  Course,
  Topic,
} from "@/lib/api/types";
import type { ChapterFileGroup } from "@/lib/chapter-utils";
import { getCourseTypeMeta, normalizeCourseType } from "@/lib/course-type";
import { MathText } from "@/lib/katex-render";
import { cn } from "@/lib/utils";

const ALL_TYPES: { value: CheatSheetType; label: string }[] = [
  { value: "FORMULAS", label: "Formulas" },
  { value: "COMPARISON", label: "Comparison" },
  { value: "TERMS", label: "Terms" },
  { value: "STEPS", label: "Steps" },
];

const TYPE_BADGE_STYLES: Record<CheatSheetType, string> = {
  FORMULAS: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400",
  COMPARISON: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  TERMS: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  STEPS: "bg-purple-500/15 text-purple-600 dark:text-purple-400",
};

const RATING_LABELS: { value: CheatSheetSelfRating; label: string; activeClass: string }[] = [
  { value: "GOT_IT", label: "Got it", activeClass: "border-emerald-500 bg-emerald-500 text-white" },
  { value: "ALMOST", label: "Almost", activeClass: "border-amber-500 bg-amber-500 text-white" },
  { value: "MISSED", label: "Missed", activeClass: "border-destructive bg-destructive text-destructive-foreground" },
];

function getDefaultTypesForCourse(courseType?: string): CheatSheetType[] {
  const norm = normalizeCourseType(courseType);
  if (norm === "PROBLEM_SOLVING") return ["FORMULAS", "STEPS"];
  if (norm === "MIXED") return ["FORMULAS", "COMPARISON"];
  return ["COMPARISON", "TERMS"];
}

function sortSheets(list: CheatSheetItem[]): CheatSheetItem[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return (b.updatedAt || "").localeCompare(a.updatedAt || "");
  });
}

export function CheatSheetsTab({
  course,
  topics,
  chapters,
  initialChapterNumber = null,
}: {
  course: Course;
  topics: Topic[];
  chapters: ChapterFileGroup[];
  initialChapterNumber?: number | null | undefined;
}) {
  const suggestedTypes = useMemo(() => getDefaultTypesForCourse(course.courseType), [course.courseType]);
  const courseTypeMeta = useMemo(() => getCourseTypeMeta(course.courseType), [course.courseType]);

  const [sheets, setSheets] = useState<CheatSheetItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [busySheetId, setBusySheetId] = useState<number | null>(null);
  const [dailyUsed, setDailyUsed] = useState<number>(0);
  const [dailyLimit, setDailyLimit] = useState<number>(15);

  const [selectedChapterNum, setSelectedChapterNum] = useState<number>(
    () => initialChapterNumber || chapters[0]?.chapterNumber || 1
  );
  const [filterMode, setFilterMode] = useState<"all" | "pinned" | "chapter">("all");
  const [selectedTypes, setSelectedTypes] = useState<CheatSheetType[]>(() => suggestedTypes);

  // Editing & Test-me state per sheet id
  const [editingSheetId, setEditingSheetId] = useState<number | null>(null);
  const [draftRows, setDraftRows] = useState<CheatSheetRowDto[]>([]);
  const [draftTitle, setDraftTitle] = useState<string>("");

  const [testModeBySheet, setTestModeBySheet] = useState<Record<number, boolean>>({});
  const [hiddenColBySheet, setHiddenColBySheet] = useState<Record<number, number>>({});
  const [revealedCellsBySheet, setRevealedCellsBySheet] = useState<Record<number, Set<number>>>({});

  useEffect(() => {
    setSelectedTypes(suggestedTypes);
  }, [suggestedTypes]);

  useEffect(() => {
    if (initialChapterNumber && chapters.some((c) => c.chapterNumber === initialChapterNumber)) {
      setSelectedChapterNum(initialChapterNumber);
    } else if (chapters.length > 0 && !chapters.some((c) => c.chapterNumber === selectedChapterNum)) {
      setSelectedChapterNum(chapters[0]!.chapterNumber);
    }
  }, [initialChapterNumber, chapters, selectedChapterNum]);

  const isRealId = Boolean(
    course.id && !String(course.id).startsWith("course-") && !String(course.id).startsWith("c-")
  );

  useEffect(() => {
    if (!isRealId) {
      setSheets([]);
      return;
    }
    let active = true;
    setLoading(true);
    browseService
      .getCheatSheets(course.id)
      .then((res) => {
        if (!active) return;
        setSheets(sortSheets(res.sheets || []));
        setDailyUsed(res.dailyUsed || 0);
        setDailyLimit(res.dailyLimit || 15);
      })
      .catch(() => {
        if (active) setSheets([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [course.id, isRealId]);

  const topicTitleMap = useMemo(() => {
    const map = new Map<number, string>();
    topics.forEach((t) => {
      if (typeof t.id === "number") {
        map.set(t.id, t.name);
      }
    });
    return map;
  }, [topics]);

  const chapterByTopicId = useMemo(() => {
    const map = new Map<number, number>();
    chapters.forEach((ch) => {
      ch.topics.forEach((t) => {
        if (typeof t.id === "number") {
          map.set(t.id, ch.chapterNumber);
        }
      });
    });
    return map;
  }, [chapters]);

  const selectedChapter = useMemo(
    () => chapters.find((c) => c.chapterNumber === selectedChapterNum) || chapters[0] || null,
    [chapters, selectedChapterNum]
  );

  const toggleTypeSelection = (val: CheatSheetType) => {
    setSelectedTypes((prev) =>
      prev.includes(val) ? (prev.length > 1 ? prev.filter((t) => t !== val) : prev) : [...prev, val]
    );
  };

  const handleGenerate = async () => {
    if (!isRealId) {
      toast.error("Save this course on the server first to generate cheat sheets.");
      return;
    }
    if (!selectedChapter) {
      toast.warning("Upload a chapter first.");
      return;
    }
    const topicIds = selectedChapter.topics
      .map((t) => Number(t.id))
      .filter((id) => Number.isFinite(id) && id > 0);
    if (topicIds.length === 0) {
      toast.warning("This chapter has no stored topic IDs yet.");
      return;
    }

    setGenerating(true);
    try {
      const res = await browseService.generateCheatSheets(course.id, {
        chapterId: selectedChapter.id,
        chapterNumber: selectedChapter.chapterNumber,
        chapterTitle: selectedChapter.chapterTitle,
        topicIds,
        tableTypes: selectedTypes,
      });
      setDailyUsed(res.dailyUsed);
      setDailyLimit(res.dailyLimit);
      setSheets((prev) => {
        const byId = new Map<number, CheatSheetItem>();
        prev.forEach((item) => byId.set(item.id, item));
        (res.sheets || []).forEach((item) => byId.set(item.id, item));
        return sortSheets(Array.from(byId.values()));
      });
      toast.success(
        res.cached
          ? "Loaded cached cheat sheets from stored chapter topics."
          : `Generated ${res.sheets.length} cheat sheet table(s)!`
      );
    } catch (err: any) {
      toast.error(err?.message || "Failed to generate cheat sheets.");
    } finally {
      setGenerating(false);
    }
  };

  const handleTogglePin = async (sheet: CheatSheetItem) => {
    setBusySheetId(sheet.id);
    try {
      const updated = await browseService.updateCheatSheet(course.id, sheet.id, {
        pinned: !sheet.pinned,
      });
      setSheets((prev) => sortSheets(prev.map((s) => (s.id === sheet.id ? updated : s))));
    } catch (err: any) {
      toast.error(err?.message || "Could not update pin state.");
    } finally {
      setBusySheetId(null);
    }
  };

  const startEditing = (sheet: CheatSheetItem) => {
    setEditingSheetId(sheet.id);
    setDraftTitle(sheet.title);
    setDraftRows(sheet.rows.map((r) => ({ ...r, cells: [...r.cells] })));
  };

  const handleSaveEdits = async (sheet: CheatSheetItem) => {
    setBusySheetId(sheet.id);
    try {
      const updated = await browseService.updateCheatSheet(course.id, sheet.id, {
        title: draftTitle.trim() || sheet.title,
        rows: draftRows,
      });
      setSheets((prev) => sortSheets(prev.map((s) => (s.id === sheet.id ? updated : s))));
      setEditingSheetId(null);
      toast.success("Cheat sheet saved.");
    } catch (err: any) {
      toast.error(err?.message || "Could not save edits.");
    } finally {
      setBusySheetId(null);
    }
  };

  const handleRegenerate = async (sheet: CheatSheetItem) => {
    setBusySheetId(sheet.id);
    try {
      const updated = await browseService.regenerateCheatSheet(course.id, sheet.id);
      setSheets((prev) => sortSheets(prev.map((s) => (s.id === sheet.id ? updated : s))));
      setRevealedCellsBySheet((prev) => ({ ...prev, [sheet.id]: new Set() }));
      setDailyUsed((u) => Math.min(dailyLimit, u + 1));
      toast.success("Cheat sheet regenerated.");
    } catch (err: any) {
      toast.error(err?.message || "Could not regenerate cheat sheet.");
    } finally {
      setBusySheetId(null);
    }
  };

  const handleDelete = async (sheetId: number) => {
    setBusySheetId(sheetId);
    try {
      await browseService.deleteCheatSheet(course.id, sheetId);
      setSheets((prev) => prev.filter((s) => s.id !== sheetId));
      toast.success("Cheat sheet deleted.");
    } catch (err: any) {
      toast.error(err?.message || "Could not delete cheat sheet.");
    } finally {
      setBusySheetId(null);
    }
  };

  const toggleTestMode = (sheet: CheatSheetItem) => {
    const next = !testModeBySheet[sheet.id];
    setTestModeBySheet((prev) => ({ ...prev, [sheet.id]: next }));
    if (next && hiddenColBySheet[sheet.id] === undefined) {
      const defaultCol = sheet.tableType === "FORMULAS" ? 0 : Math.min(1, Math.max(0, sheet.columns.length - 1));
      setHiddenColBySheet((prev) => ({ ...prev, [sheet.id]: defaultCol }));
    }
    if (next && editingSheetId === sheet.id) {
      setEditingSheetId(null);
    }
  };

  const handleRevealRow = (sheetId: number, rowIdx: number) => {
    setRevealedCellsBySheet((prev) => {
      const next = new Set(prev[sheetId] || []);
      next.add(rowIdx);
      return { ...prev, [sheetId]: next };
    });
  };

  const handleRevealAll = (sheet: CheatSheetItem) => {
    setRevealedCellsBySheet((prev) => ({
      ...prev,
      [sheet.id]: new Set(sheet.rows.map((_, idx) => idx)),
    }));
  };

  const handleResetTest = async (sheet: CheatSheetItem) => {
    setRevealedCellsBySheet((prev) => ({ ...prev, [sheet.id]: new Set() }));
    try {
      const updated = await browseService.updateCheatSheet(course.id, sheet.id, {
        selfTestResults: {},
      });
      setSheets((prev) => prev.map((s) => (s.id === sheet.id ? updated : s)));
    } catch {}
  };

  const handleRateRow = async (
    sheet: CheatSheetItem,
    rowIdx: number,
    rating: CheatSheetSelfRating
  ) => {
    const nextRatings: Record<string, CheatSheetSelfRating> = {
      ...(sheet.selfTestResults || {}),
      [String(rowIdx)]: rating,
    };
    setSheets((prev) =>
      prev.map((s) => (s.id === sheet.id ? { ...s, selfTestResults: nextRatings } : s))
    );
    try {
      await browseService.updateCheatSheet(course.id, sheet.id, {
        selfTestResults: nextRatings,
      });
    } catch (err: any) {
      toast.error(err?.message || "Could not save self-test rating.");
    }
  };

  const visibleSheets = useMemo(() => {
    return sheets.filter((s) => {
      if (filterMode === "pinned") return s.pinned;
      if (filterMode === "chapter" && selectedChapter) {
        return s.chapterNumber === selectedChapter.chapterNumber || s.chapterId === selectedChapter.id;
      }
      return true;
    });
  }, [sheets, filterMode, selectedChapter]);

  return (
    <div className="space-y-4 pb-6">
      {/* AI-generated disclaimer + quota bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-500/25 bg-indigo-500/5 px-3.5 py-2.5 text-xs">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Sparkles className="h-4 w-4 shrink-0 text-indigo-500" />
          <span>
            Cheat sheets are <strong>AI-generated strictly from your chapter&apos;s stored topics</strong>. Review against slides and edit any cell anytime.
          </span>
        </div>
        <span className="rounded-full bg-background px-2.5 py-0.5 text-[11px] font-semibold text-foreground border border-border/70 tabular-nums">
          {dailyUsed} / {dailyLimit} today
        </span>
      </div>

      {/* Generation Controls */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 flex-1 min-w-[200px]">
            <label htmlFor="cheat-sheet-chapter-select" className="text-xs font-semibold text-foreground">
              Chapter
            </label>
            <select
              id="cheat-sheet-chapter-select"
              value={selectedChapter?.chapterNumber || 1}
              onChange={(e) => setSelectedChapterNum(Number(e.target.value))}
              className="flex h-9 w-full rounded-xl border border-input bg-background px-3 text-xs font-medium"
            >
              {chapters.length === 0 ? (
                <option value={1}>No chapters uploaded yet</option>
              ) : (
                chapters.map((ch) => (
                  <option key={ch.id} value={ch.chapterNumber}>
                    {ch.chapterTitle} ({ch.topics.length} topics)
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-foreground">Table Types</span>
              <span className="text-[11px] text-muted-foreground">
                Suggested for {courseTypeMeta.label}: {suggestedTypes.join(", ").toLowerCase()}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {ALL_TYPES.map((opt) => {
                const active = selectedTypes.includes(opt.value);
                const isSuggested = suggestedTypes.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => toggleTypeSelection(opt.value)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs font-semibold transition",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-muted"
                    )}
                  >
                    {opt.label}
                    {isSuggested && " ★"}
                  </button>
                );
              })}
            </div>
          </div>

          <Button
            type="button"
            variant="magic"
            size="sm"
            disabled={generating || chapters.length === 0 || dailyUsed >= dailyLimit}
            onClick={handleGenerate}
            className="h-9 gap-1.5 rounded-xl px-4 text-xs font-semibold"
          >
            {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Table2 className="h-3.5 w-3.5" />}
            Generate Cheat Sheets
          </Button>
        </div>

        {/* Filter bar */}
        {sheets.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-2.5">
            {(
              [
                { id: "all", label: `All (${sheets.length})` },
                { id: "pinned", label: `Pinned (${sheets.filter((s) => s.pinned).length})` },
                { id: "chapter", label: "Selected Chapter" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={cn(
                  "rounded-lg px-2.5 py-1 text-xs font-semibold transition",
                  filterMode === tab.id
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}
      </Card>

      {loading ? (
        <div className="flex items-center justify-center py-10 text-xs text-muted-foreground gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading cheat sheets...
        </div>
      ) : visibleSheets.length === 0 ? (
        <div className="rounded-xl border border-dashed py-12 text-center text-muted-foreground space-y-2">
          <Table2 className="h-8 w-8 mx-auto opacity-45" />
          <div className="text-sm font-semibold text-foreground">No cheat sheet tables yet</div>
          <p className="text-xs max-w-sm mx-auto">
            Pick a chapter and table type above to generate structured review tables from your stored topics.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleSheets.map((sheet) => {
            const isEditing = editingSheetId === sheet.id;
            const isTestMode = Boolean(testModeBySheet[sheet.id]);
            const hiddenCol = hiddenColBySheet[sheet.id] ?? 0;
            const revealedSet = revealedCellsBySheet[sheet.id] || new Set<number>();
            const isBusy = busySheetId === sheet.id;
            const chapterNum = sheet.chapterNumber || 1;
            const ratingsMap = sheet.selfTestResults || {};
            const rowsToRender = isEditing ? draftRows : sheet.rows;

            return (
              <Card key={sheet.id} className="p-4 sm:p-5 space-y-3" data-testid={`cheat-sheet-card-${sheet.id}`}>
                {/* Card Header */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {isEditing ? (
                        <Input
                          dir="auto"
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          className="h-8 max-w-xs text-sm font-bold"
                        />
                      ) : (
                        <h3 dir="auto" className="text-base font-bold text-foreground">
                          {sheet.title}
                        </h3>
                      )}
                      <span
                        className={cn(
                          "rounded-md px-2 py-0.5 text-[10px] font-bold uppercase",
                          TYPE_BADGE_STYLES[sheet.tableType] || "bg-muted text-muted-foreground"
                        )}
                      >
                        {sheet.tableType}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Link
                        to="/courses/$courseId/chapters/$chapterId"
                        params={{ courseId: String(course.id), chapterId: String(chapterNum) }}
                        className="font-medium text-primary hover:underline"
                      >
                        {sheet.chapterTitle}
                      </Link>
                      <span>•</span>
                      <span>{sheet.rows.length} rows</span>
                      {sheet.modelUsed && (
                        <>
                          <span>•</span>
                          <span className="text-[11px] opacity-75">{sheet.modelUsed}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      variant={isTestMode ? "magic" : "outline"}
                      size="sm"
                      className="h-8 gap-1 rounded-xl px-2.5 text-xs font-semibold"
                      onClick={() => toggleTestMode(sheet)}
                    >
                      {isTestMode ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                      Test me
                    </Button>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={sheet.pinned ? "Unpin table" : "Pin table"}
                      disabled={isBusy}
                      onClick={() => handleTogglePin(sheet)}
                      className="h-8 w-8 p-0 rounded-xl"
                    >
                      <Star
                        className={cn(
                          "h-4 w-4",
                          sheet.pinned ? "fill-amber-400 text-amber-500" : "text-muted-foreground"
                        )}
                      />
                    </Button>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label="Table actions"
                          className="h-8 w-8 p-0 rounded-xl"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onClick={() => (isEditing ? setEditingSheetId(null) : startEditing(sheet))}
                        >
                          <Edit3 className="h-3.5 w-3.5 mr-2" />
                          {isEditing ? "Cancel editing" : "Edit cells"}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => toggleTestMode(sheet)}>
                          <EyeOff className="h-3.5 w-3.5 mr-2" />
                          {isTestMode ? "Exit Test me" : "Test me"}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleRegenerate(sheet)}>
                          <RefreshCw className="h-3.5 w-3.5 mr-2" />
                          Regenerate
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => handleDelete(sheet.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 mr-2" />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                {/* Test me column picker & controls */}
                {isTestMode && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-foreground">Hide column:</span>
                      {sheet.columns.map((col, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setHiddenColBySheet((prev) => ({ ...prev, [sheet.id]: idx }));
                            setRevealedCellsBySheet((prev) => ({ ...prev, [sheet.id]: new Set() }));
                          }}
                          className={cn(
                            "rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition",
                            hiddenCol === idx
                              ? "border-amber-500 bg-amber-500 text-white"
                              : "border-border bg-background text-muted-foreground hover:bg-muted"
                          )}
                        >
                          <bdi dir="auto">{col}</bdi>
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                        Rated: {Object.keys(ratingsMap).length}/{sheet.rows.length}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => handleRevealAll(sheet)}
                      >
                        Reveal all
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => handleResetTest(sheet)}
                      >
                        <RotateCcw className="h-3 w-3 mr-1" /> Reset
                      </Button>
                    </div>
                  </div>
                )}

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto rounded-xl border border-border/70">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-muted/50">
                      <tr>
                        {sheet.columns.map((col, colIdx) => (
                          <th
                            key={colIdx}
                            dir="auto"
                            className="border-b border-border/60 px-3 py-2 font-bold text-foreground"
                          >
                            <bdi dir="auto">{col}</bdi>
                          </th>
                        ))}
                        <th className="border-b border-border/60 px-3 py-2 font-bold text-muted-foreground w-36">
                          Source Topic
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rowsToRender.map((row, rIdx) => {
                        const topicChapterNum = chapterByTopicId.get(row.sourceTopicId) || chapterNum;
                        const topicLabel =
                          row.sourceTopicTitle || topicTitleMap.get(row.sourceTopicId) || `Topic ${row.sourceTopicId}`;
                        const isRevealed = revealedSet.has(rIdx);
                        const rowRating = ratingsMap[String(rIdx)];

                        return (
                          <tr key={rIdx} className="border-b border-border/40 last:border-b-0 hover:bg-muted/20">
                            {sheet.columns.map((_, cIdx) => {
                              const cellVal = row.cells[cIdx] ?? "";
                              const isFormulaCol = sheet.tableType === "FORMULAS" && cIdx === 0;
                              const isHidden = isTestMode && hiddenCol === cIdx && !isRevealed;

                              return (
                                <td key={cIdx} dir="auto" className="px-3 py-2.5 align-top">
                                  {isEditing ? (
                                    <Input
                                      dir="auto"
                                      value={cellVal}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setDraftRows((prev) =>
                                          prev.map((dr, idx) =>
                                            idx === rIdx
                                              ? {
                                                  ...dr,
                                                  cells: dr.cells.map((cell, ci) => (ci === cIdx ? val : cell)),
                                                }
                                              : dr
                                          )
                                        );
                                      }}
                                      className="h-8 text-xs"
                                    />
                                  ) : isHidden ? (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="h-7 gap-1 text-[11px]"
                                      onClick={() => handleRevealRow(sheet.id, rIdx)}
                                    >
                                      <Eye className="h-3 w-3" /> Reveal
                                    </Button>
                                  ) : (
                                    <div className="space-y-1.5">
                                      <MathText text={cellVal} forceMath={isFormulaCol} />
                                      {isTestMode && hiddenCol === cIdx && isRevealed && (
                                        <div className="flex flex-wrap gap-1 pt-1">
                                          {RATING_LABELS.map((rl) => (
                                            <button
                                              key={rl.value}
                                              type="button"
                                              onClick={() => handleRateRow(sheet, rIdx, rl.value)}
                                              className={cn(
                                                "rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition",
                                                rowRating === rl.value
                                                  ? rl.activeClass
                                                  : "border-border bg-background text-muted-foreground hover:bg-muted"
                                              )}
                                            >
                                              {rl.label}
                                            </button>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </td>
                              );
                            })}
                            <td className="px-3 py-2.5 align-top">
                              <Link
                                to="/courses/$courseId/chapters/$chapterId"
                                params={{ courseId: String(course.id), chapterId: String(topicChapterNum) }}
                                search={{ topicId: String(row.sourceTopicId) } as any}
                                className="inline-flex items-center rounded-md bg-muted/70 px-2 py-0.5 text-[11px] font-medium text-primary hover:underline"
                              >
                                <bdi dir="auto">{topicLabel}</bdi>
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Stacked Cards */}
                <div className="md:hidden space-y-2.5" data-testid={`cheat-sheet-mobile-cards-${sheet.id}`}>
                  {rowsToRender.map((row, rIdx) => {
                    const topicChapterNum = chapterByTopicId.get(row.sourceTopicId) || chapterNum;
                    const topicLabel =
                      row.sourceTopicTitle || topicTitleMap.get(row.sourceTopicId) || `Topic ${row.sourceTopicId}`;
                    const isRevealed = revealedSet.has(rIdx);
                    const rowRating = ratingsMap[String(rIdx)];

                    return (
                      <div key={rIdx} className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-2 text-xs">
                        {sheet.columns.map((colName, cIdx) => {
                          const cellVal = row.cells[cIdx] ?? "";
                          const isFormulaCol = sheet.tableType === "FORMULAS" && cIdx === 0;
                          const isHidden = isTestMode && hiddenCol === cIdx && !isRevealed;
                          return (
                            <div key={cIdx} className="space-y-0.5">
                              <div dir="auto" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                <bdi dir="auto">{colName}</bdi>
                              </div>
                              {isEditing ? (
                                <Input
                                  dir="auto"
                                  value={cellVal}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDraftRows((prev) =>
                                      prev.map((dr, idx) =>
                                        idx === rIdx
                                          ? {
                                              ...dr,
                                              cells: dr.cells.map((cell, ci) => (ci === cIdx ? val : cell)),
                                            }
                                          : dr
                                      )
                                    );
                                  }}
                                  className="h-8 text-xs"
                                />
                              ) : isHidden ? (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 gap-1 text-[11px]"
                                  onClick={() => handleRevealRow(sheet.id, rIdx)}
                                >
                                  <Eye className="h-3 w-3" /> Reveal
                                </Button>
                              ) : (
                                <div dir="auto" className="text-foreground">
                                  <MathText text={cellVal} forceMath={isFormulaCol} />
                                </div>
                              )}
                              {isTestMode && hiddenCol === cIdx && isRevealed && (
                                <div className="flex flex-wrap gap-1 pt-1">
                                  {RATING_LABELS.map((rl) => (
                                    <button
                                      key={rl.value}
                                      type="button"
                                      onClick={() => handleRateRow(sheet, rIdx, rl.value)}
                                      className={cn(
                                        "rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition",
                                        rowRating === rl.value
                                          ? rl.activeClass
                                          : "border-border bg-background text-muted-foreground hover:bg-muted"
                                      )}
                                    >
                                      {rl.label}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                        <div className="pt-1 border-t border-border/50 flex items-center justify-between text-[11px]">
                          <span className="text-muted-foreground">Source:</span>
                          <Link
                            to="/courses/$courseId/chapters/$chapterId"
                            params={{ courseId: String(course.id), chapterId: String(topicChapterNum) }}
                            search={{ topicId: String(row.sourceTopicId) } as any}
                            className="font-medium text-primary hover:underline"
                          >
                            <bdi dir="auto">{topicLabel}</bdi>
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Edit Footer */}
                {isEditing && (
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <Button type="button" variant="outline" size="sm" onClick={() => setEditingSheetId(null)}>
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      variant="magic"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => handleSaveEdits(sheet)}
                      className="gap-1.5"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Save changes
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
