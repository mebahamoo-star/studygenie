import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ExamWarningMascotModal,
  LATE_GENIE_ANIMATED_ASSET,
  LATE_GENIE_STATIC_ASSET,
  prefersReducedMotionNow,
} from "./ExamWarningMascotModal";
import type { DashboardSummaryData } from "@/lib/api/services";
import type { Exam } from "@/lib/exam";
import {
  LATE_GENIE_ROUTE_DELAY_MS,
  isLateGenieDismissedToday,
  markLateGenieDismissedToday,
  shouldShowLateGenie,
  type LateGenieDecision,
} from "@/lib/late-genie";

export interface LateGenieManagerProps {
  path: string;
  userId?: number | string | null;
  fallbackExams?: readonly Exam[];
  onNavigateToPlan?: () => void;
  devPreviewOpen?: boolean;
  onDevPreviewOpenChange?: (open: boolean) => void;
}

export function hasOtherOpenModalInDom(): boolean {
  if (typeof document === "undefined") return false;
  const candidates = document.querySelectorAll(
    '[role="dialog"]:not([data-late-genie-modal="true"]), [role="alertdialog"], [aria-modal="true"]:not([data-late-genie-modal="true"])'
  );
  for (const el of Array.from(candidates)) {
    if (el.getAttribute("aria-hidden") === "true") continue;
    if (el.getAttribute("data-state") === "closed") continue;
    return true;
  }
  return false;
}

/**
 * Observes the existing React Query `["dashboard-summary", ...]` cache entry
 * (zero extra HTTP requests) and displays `ExamWarningMascotModal` at most once
 * per course per calendar day per user, after a 3s route-load delay and only
 * when no other modal is open.
 */
export function LateGenieManager({
  path,
  userId,
  fallbackExams = [],
  onNavigateToPlan,
  devPreviewOpen = false,
  onDevPreviewOpenChange,
}: LateGenieManagerProps) {
  const queryClient = useQueryClient();

  const readCachedSummary = useCallback((): DashboardSummaryData | null => {
    const queries = queryClient
      .getQueryCache()
      .findAll({ queryKey: ["dashboard-summary"] });
    let latestData: DashboardSummaryData | null = null;
    let latestUpdatedAt = -1;

    for (const q of queries) {
      const keyUserId = q.queryKey[1];
      if (
        userId != null &&
        keyUserId != null &&
        keyUserId !== "anon" &&
        String(keyUserId) !== String(userId)
      ) {
        continue;
      }
      const data = q.state.data as DashboardSummaryData | undefined;
      if (data && q.state.dataUpdatedAt >= latestUpdatedAt) {
        latestData = data;
        latestUpdatedAt = q.state.dataUpdatedAt;
      }
    }
    return latestData;
  }, [queryClient, userId]);

  const [summary, setSummary] = useState<DashboardSummaryData | null>(() =>
    readCachedSummary()
  );
  const [routeReady, setRouteReady] = useState(false);
  const [activeAlert, setActiveAlert] = useState<LateGenieDecision | null>(null);
  const [dismissVersion, setDismissVersion] = useState(0);
  const preloadedAssetsRef = useRef<Set<string>>(new Set());

  // Sync with React Query's existing dashboard-summary cache without issuing any request
  useEffect(() => {
    setSummary(readCachedSummary());
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (event?.query?.queryKey?.[0] === "dashboard-summary") {
        setSummary(readCachedSummary());
      }
    });
    return unsubscribe;
  }, [queryClient, readCachedSummary]);

  // Enforce 3-second quiet window after every route load / navigation
  useEffect(() => {
    setRouteReady(false);
    const timer = setTimeout(() => {
      setRouteReady(true);
    }, LATE_GENIE_ROUTE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [path]);

  const candidate = useMemo(() => {
    void dismissVersion;
    if (!summary?.plans?.length) return null;

    const eligiblePlans = summary.plans.filter(
      (plan) =>
        Boolean(plan?.courseName?.trim()) &&
        !isLateGenieDismissedToday(plan.courseName)
    );
    if (eligiblePlans.length === 0) return null;

    const effectiveExams =
      summary.exams && summary.exams.length > 0 ? summary.exams : fallbackExams;

    return shouldShowLateGenie(eligiblePlans, effectiveExams, new Date());
  }, [summary, fallbackExams, dismissVersion]);

  // Preload only when the trigger condition is true, respecting prefers-reduced-motion
  useEffect(() => {
    if (!candidate || typeof Image === "undefined") return;
    const asset = prefersReducedMotionNow()
      ? LATE_GENIE_STATIC_ASSET
      : LATE_GENIE_ANIMATED_ASSET;
    if (preloadedAssetsRef.current.has(asset)) return;
    preloadedAssetsRef.current.add(asset);
    const img = new Image();
    img.src = asset;
  }, [candidate]);

  // Open only after the 3s route delay and when no other modal is open
  useEffect(() => {
    if (!routeReady || !candidate || activeAlert || devPreviewOpen) return;

    const tryOpen = () => {
      if (hasOtherOpenModalInDom()) return false;
      if (isLateGenieDismissedToday(candidate.courseName)) return true;
      markLateGenieDismissedToday(candidate.courseName);
      setActiveAlert(candidate);
      return true;
    };

    if (tryOpen()) return;

    if (typeof MutationObserver === "undefined" || typeof document === "undefined") {
      return;
    }

    const observer = new MutationObserver(() => {
      if (tryOpen()) {
        observer.disconnect();
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["role", "aria-modal", "aria-hidden", "data-state"],
    });

    return () => observer.disconnect();
  }, [routeReady, candidate, activeAlert, devPreviewOpen]);

  const isPreviewShowing = devPreviewOpen && !activeAlert;
  const isOpen = Boolean(activeAlert) || devPreviewOpen;

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) return;
    if (activeAlert) {
      markLateGenieDismissedToday(activeAlert.courseName);
      setActiveAlert(null);
      setDismissVersion((v) => v + 1);
    }
    if (devPreviewOpen) {
      onDevPreviewOpenChange?.(false);
    }
  };

  return (
    <ExamWarningMascotModal
      open={isOpen}
      onOpenChange={handleOpenChange}
      courseName={
        activeAlert
          ? activeAlert.courseName
          : isPreviewShowing
            ? "Algorithms"
            : undefined
      }
      daysRemaining={
        activeAlert
          ? activeAlert.daysRemaining
          : isPreviewShowing
            ? 2
            : undefined
      }
      onCourseClick={onNavigateToPlan}
    />
  );
}
