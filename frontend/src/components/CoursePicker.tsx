import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useRouterState } from "@tanstack/react-router";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeftRight, Check, Plus, Search, X } from "lucide-react";
import type { Course } from "@/lib/api/types";
import { getCourseTheme } from "@/routes/-quiz/courseTheme";
import { cn } from "@/lib/utils";

export interface CoursePickerProps {
  courses: Course[];
  selectedCourseId: string;
  onSelectCourse: (courseId: string) => void;
  disabled?: boolean;
  disabledTooltip?: string;
  label?: string;
  className?: string;
  /** Optional signal (e.g., quiz phase) that closes the picker when it changes. */
  closeSignal?: unknown;
}

interface PopoverPosition {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
  placement: "top" | "bottom";
}

const VIEWPORT_MARGIN = 12;
const TRIGGER_OFFSET = 8;
const DESKTOP_POPOVER_WIDTH = 288; // w-72
const MOBILE_MEDIA_QUERY = "(max-width: 639px)";

function computePopoverPosition(
  triggerEl: HTMLElement,
  popoverEl: HTMLElement | null,
): PopoverPosition {
  const rect = triggerEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(DESKTOP_POPOVER_WIDTH, Math.max(200, vw - VIEWPORT_MARGIN * 2));

  const isRtl =
    window.getComputedStyle(triggerEl).direction === "rtl" ||
    document.documentElement.dir === "rtl";

  // Anchor to the trigger's end edge in LTR (right) and start/left edge in RTL
  const rawLeft = isRtl ? rect.left : rect.right - width;
  const left = Math.max(VIEWPORT_MARGIN, Math.min(rawLeft, vw - width - VIEWPORT_MARGIN));

  const maxVhHeight = Math.floor(vh * 0.6);
  const spaceBelow = vh - rect.bottom - TRIGGER_OFFSET - VIEWPORT_MARGIN;
  const spaceAbove = rect.top - TRIGGER_OFFSET - VIEWPORT_MARGIN;
  const measuredHeight = popoverEl?.scrollHeight || 280;

  const shouldFlipAbove = measuredHeight > spaceBelow && spaceAbove > spaceBelow;
  const availableSpace = shouldFlipAbove ? spaceAbove : spaceBelow;
  const maxHeight = Math.max(120, Math.min(maxVhHeight, availableSpace));

  if (shouldFlipAbove) {
    return {
      left,
      width,
      maxHeight,
      bottom: vh - rect.top + TRIGGER_OFFSET,
      placement: "top",
    };
  }

  return {
    left,
    width,
    maxHeight,
    top: rect.bottom + TRIGGER_OFFSET,
    placement: "bottom",
  };
}

export function CoursePicker({
  courses,
  selectedCourseId,
  onSelectCourse,
  disabled = false,
  disabledTooltip = "Finish or exit the quiz to change course",
  label = "Change course",
  className,
  closeSignal,
}: CoursePickerProps) {
  const prefersReduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(MOBILE_MEDIA_QUERY).matches : false,
  );
  const [position, setPosition] = useState<PopoverPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const shouldRestoreFocusRef = useRef(false);
  const wasOpenRef = useRef(false);

  const locationHref = useRouterState({ select: (s) => s.location.href });
  const prevHrefRef = useRef(locationHref);
  const prevCloseSignalRef = useRef(closeSignal);

  const closePicker = useCallback((restoreFocus: boolean) => {
    shouldRestoreFocusRef.current = restoreFocus;
    setOpen(false);
  }, []);

  // Track < sm (640px) breakpoint for mobile bottom sheet vs desktop popover
  useEffect(() => {
    const mql = window.matchMedia(MOBILE_MEDIA_QUERY);
    const update = () => setIsMobile(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);

  const filteredCourses = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.code && c.code.toLowerCase().includes(q)),
    );
  }, [courses, query]);

  // Reset search/highlight on open, and return focus to trigger when closed
  useEffect(() => {
    if (!open) {
      setQuery("");
      setPosition(null);
      if (wasOpenRef.current && shouldRestoreFocusRef.current) {
        shouldRestoreFocusRef.current = false;
        triggerRef.current?.focus();
      }
      wasOpenRef.current = false;
      return;
    }

    wasOpenRef.current = true;
    const selectedIdx = filteredCourses.findIndex((c) => String(c.id) === selectedCourseId);
    setHighlightedIdx(selectedIdx >= 0 ? selectedIdx : 0);

    if (courses.length > 5) {
      const focusTimer = window.setTimeout(() => searchInputRef.current?.focus(), 30);
      return () => window.clearTimeout(focusTimer);
    }
  }, [open, courses.length, filteredCourses, selectedCourseId]);

  // Close on route change
  useEffect(() => {
    if (prevHrefRef.current !== locationHref) {
      prevHrefRef.current = locationHref;
      if (open) closePicker(false);
    }
  }, [locationHref, open, closePicker]);

  // Close when disabled becomes true or external closeSignal (e.g. quiz phase) changes
  useEffect(() => {
    if (prevCloseSignalRef.current !== closeSignal) {
      prevCloseSignalRef.current = closeSignal;
      if (open) closePicker(false);
    }
  }, [closeSignal, open, closePicker]);

  useEffect(() => {
    if (disabled && open) {
      closePicker(false);
    }
  }, [disabled, open, closePicker]);

  // Compute & update desktop popover position; update on scroll, close on window resize
  const updateDesktopPosition = useCallback(() => {
    if (!open || isMobile || !triggerRef.current) return;
    setPosition(computePopoverPosition(triggerRef.current, popoverRef.current));
  }, [open, isMobile]);

  useLayoutEffect(() => {
    if (!open || isMobile) return;
    updateDesktopPosition();
    const rafId = requestAnimationFrame(updateDesktopPosition);
    return () => cancelAnimationFrame(rafId);
  }, [open, isMobile, filteredCourses.length, updateDesktopPosition]);

  useEffect(() => {
    if (!open) return;

    let initialWidth = window.innerWidth;
    const handleResize = () => {
      // On mobile, ignore height-only resizes (e.g. virtual keyboard opening for search)
      if (isMobile && window.innerWidth === initialWidth) return;
      initialWidth = window.innerWidth;
      closePicker(false);
    };

    window.addEventListener("resize", handleResize);

    if (!isMobile) {
      window.addEventListener("scroll", updateDesktopPosition, {
        capture: true,
        passive: true,
      });
    }

    return () => {
      window.removeEventListener("resize", handleResize);
      if (!isMobile) {
        window.removeEventListener("scroll", updateDesktopPosition, {
          capture: true,
        });
      }
    };
  }, [open, isMobile, updateDesktopPosition, closePicker]);

  // Lock body scroll while mobile bottom sheet is open
  useEffect(() => {
    if (!open || !isMobile) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open, isMobile]);

  // Close on outside click (check both trigger and portaled popover/sheet)
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      const focusWasInside = Boolean(popoverRef.current?.contains(document.activeElement));
      closePicker(focusWasInside);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
    };
  }, [open, closePicker]);

  // Keyboard navigation
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closePicker(true);
        return;
      }
      if (e.key === "Tab") {
        closePicker(false);
        return;
      }
      if (filteredCourses.length === 0) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlightedIdx((prev) => (prev + 1) % filteredCourses.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlightedIdx((prev) => (prev - 1 + filteredCourses.length) % filteredCourses.length);
      } else if (e.key === "Enter") {
        const chosen = filteredCourses[highlightedIdx];
        if (chosen) {
          e.preventDefault();
          onSelectCourse(String(chosen.id));
          closePicker(true);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, filteredCourses, highlightedIdx, onSelectCourse, closePicker]);

  if (courses.length === 0) return null;

  const listContent = (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5">
      {courses.length > 5 && (
        <div className="relative mb-1 shrink-0">
          <Search
            className="pointer-events-none absolute start-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setHighlightedIdx(0);
            }}
            placeholder="Search courses..."
            aria-label="Search courses"
            className="w-full rounded-xl border border-border/70 bg-muted/40 py-1.5 ps-8 pe-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
      )}

      <div
        role="listbox"
        aria-label="Select course"
        className="min-h-0 flex-1 space-y-1 overflow-y-auto pe-0.5"
      >
        {filteredCourses.length === 0 ? (
          <div className="py-4 text-center text-xs text-muted-foreground">No matching courses</div>
        ) : (
          filteredCourses.map((course, idx) => {
            const idStr = String(course.id);
            const isSelected = idStr === selectedCourseId;
            const isHighlighted = idx === highlightedIdx;
            const theme = getCourseTheme(course.name);
            const codeLabel = course.code || `C-${course.id}`;

            return (
              <button
                key={idStr}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setHighlightedIdx(idx)}
                onClick={() => {
                  onSelectCourse(idStr);
                  closePicker(true);
                }}
                className={cn(
                  "flex w-full items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-start text-xs transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
                  isSelected
                    ? "border-indigo-500/45 bg-indigo-500/12 text-foreground shadow-2xs"
                    : isHighlighted
                      ? "border-border/70 bg-muted/60 text-foreground"
                      : "border-transparent bg-transparent text-foreground/90 hover:-translate-y-px hover:bg-muted/50",
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-2.5 w-2.5 shrink-0 rounded-full bg-gradient-to-br",
                      theme.gradientBg,
                    )}
                  />
                  <span className="shrink-0 font-mono text-[11px] font-semibold text-muted-foreground">
                    {codeLabel}
                  </span>
                  <span className="truncate font-bold">
                    <bdi>{course.name}</bdi>
                  </span>
                </div>

                {isSelected && (
                  <Check
                    className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })
        )}
      </div>

      <Link
        to="/courses"
        onClick={() => closePicker(false)}
        className="mt-1 flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-dashed border-border/80 px-3 py-2 text-xs font-semibold text-muted-foreground transition hover:border-indigo-500/50 hover:bg-indigo-500/5 hover:text-indigo-600 dark:hover:text-indigo-400"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Add course</span>
      </Link>
    </div>
  );

  const portalContent =
    typeof document !== "undefined"
      ? createPortal(
          <AnimatePresence>
            {open && !isMobile && (
              <motion.div
                ref={popoverRef}
                key="course-picker-desktop"
                initial={
                  prefersReduced
                    ? false
                    : {
                        opacity: 0,
                        scale: 0.96,
                        y: position?.placement === "top" ? 4 : -4,
                      }
                }
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={
                  prefersReduced
                    ? { opacity: 0 }
                    : {
                        opacity: 0,
                        scale: 0.96,
                        y: position?.placement === "top" ? 4 : -4,
                      }
                }
                transition={{ duration: 0.15, ease: "easeOut" }}
                style={{
                  position: "fixed",
                  left: position?.left ?? VIEWPORT_MARGIN,
                  top: position?.top,
                  bottom: position?.bottom,
                  width: position?.width ?? DESKTOP_POPOVER_WIDTH,
                  maxHeight: position?.maxHeight ?? "60vh",
                  visibility: position ? "visible" : "hidden",
                }}
                className="z-[1000] flex flex-col overflow-hidden rounded-2xl border border-border bg-card p-2.5 text-card-foreground shadow-2xl ring-1 ring-black/5 dark:ring-white/10"
              >
                {listContent}
              </motion.div>
            )}

            {open && isMobile && (
              <div key="course-picker-mobile" className="fixed inset-0 z-[1000]">
                <motion.div
                  initial={prefersReduced ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  onClick={() => closePicker(true)}
                  className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
                />
                <motion.div
                  ref={popoverRef}
                  initial={prefersReduced ? false : { y: "100%" }}
                  animate={{ y: 0 }}
                  exit={prefersReduced ? { opacity: 0 } : { y: "100%" }}
                  transition={{ duration: 0.2, ease: "easeOut" }}
                  className="fixed inset-x-0 bottom-0 z-[1001] flex max-h-[80dvh] flex-col rounded-t-2xl border-t border-border bg-card p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-card-foreground shadow-2xl"
                >
                  <div className="mb-3 flex shrink-0 items-center justify-between">
                    <span className="text-sm font-bold text-foreground">Select a course</span>
                    <button
                      type="button"
                      onClick={() => closePicker(true)}
                      aria-label="Close course picker"
                      className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-muted"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  {listContent}
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body,
        )
      : null;

  return (
    <div className={cn("relative inline-block", className)}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={disabled ? disabledTooltip : label}
        onClick={() => {
          if (disabled) return;
          if (open) {
            closePicker(true);
          } else {
            setOpen(true);
          }
        }}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-background/85 px-3 py-1 text-xs font-semibold text-foreground shadow-2xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
          disabled
            ? "cursor-not-allowed opacity-50"
            : "cursor-pointer hover:border-indigo-500/50 hover:bg-indigo-500/5",
        )}
      >
        <ArrowLeftRight className="h-3.5 w-3.5 text-indigo-500" aria-hidden="true" />
        <span>{label}</span>
      </button>

      {portalContent}
    </div>
  );
}
