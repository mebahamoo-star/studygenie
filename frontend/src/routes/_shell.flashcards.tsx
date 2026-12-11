import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Brain,
  CheckCircle2,
  Flame,
  Loader2,
  AlertTriangle,
  Lock,
  Plus,
  Upload,
  RotateCcw,
  Sparkles,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";
import { useSound } from "./-quiz/useSound";
import { SoundToggle } from "./-quiz/SoundToggle";
import { getCourseTheme } from "./-quiz/courseTheme";
import { FlashcardIntro } from "./-flashcards/FlashcardIntro";
import { FlashcardSoundSettings, useFlashcardAudio } from "@/components/FlashcardSoundSettings";
import { Card, PageTitle } from "@/components/AppShell";
import { Genie } from "@/components/Genie";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { pageHead } from "@/lib/head";
import { browseService, studyService } from "@/lib/api/services";
import { fetchApi } from "@/lib/api/client";
import { useApp } from "@/lib/app-state";
import {
  getActiveCourse,
  getUserCourses,
  getUserStoragePrefix,
  getUserTaskKits,
  saveUserTaskKits,
  isCourseMaterialUploaded,
} from "@/lib/courses-util";
import type { Course, ProgressResponse, Sm2Rating } from "@/lib/api/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_shell/flashcards")({
  head: pageHead("Flashcards", "Review flashcards with spaced repetition."),
  component: Flashcards,
});

const ratings: { label: string; keyHint: string; cls: string; sub: string; xpLabel: string; rating: Sm2Rating }[] = [
  { label: "Again", keyHint: "1", cls: "bg-destructive text-destructive-foreground", sub: "<1m", xpLabel: "0 XP", rating: "AGAIN" },
  { label: "Hard", keyHint: "2", cls: "bg-warning text-primary-foreground", sub: "6m", xpLabel: "+5 XP", rating: "HARD" },
  { label: "Good", keyHint: "3", cls: "bg-success text-primary-foreground", sub: "1d", xpLabel: "+15 XP", rating: "GOOD" },
  { label: "Easy", keyHint: "4", cls: "bg-info text-primary-foreground", sub: "4d", xpLabel: "+25 XP", rating: "EASY" },
];

interface FlashcardItem {
  id: string;
  q: string;
  a: string;
  chapter?: string | undefined;
  hint?: string | undefined;
  isDue?: boolean | undefined;
  requeued?: boolean | undefined;
}

function isRtlContent(text?: string): boolean {
  return Boolean(text && /[\u0600-\u06FF]/.test(text));
}

function Flashcards() {
  const { user, points, streak, refreshGamification, celebrateBadges } = useApp();
  const { muted, toggleMute } = useSound();
  const audio = useFlashcardAudio(muted);
  const prefersReduced = useReducedMotion();
  const [phase, setPhase] = useState<"intro" | "study">("intro");
  const [hasCourses, setHasCourses] = useState<boolean | null>(null);
  const [loadingDeck, setLoadingDeck] = useState<boolean>(false);
  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [cards, setCards] = useState<FlashcardItem[]>([]);
  const [cardIndex, setCardIndex] = useState(0);
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const [flip, setFlip] = useState(false);
  const [kitId, setKitId] = useState<string | null>(null);
  const [deckProgress, setDeckProgress] = useState<ProgressResponse | null>(null);
  const [sessionCompleted, setSessionCompleted] = useState(false);
  const [correctStreak, setCorrectStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [genieCheer, setGenieCheer] = useState<string | null>(null);
  const confettiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [sessionStats, setSessionStats] = useState({
    again: 0,
    hard: 0,
    good: 0,
    easy: 0,
    totalPoints: 0,
  });
  const [xpPopups, setXpPopups] = useState<{ id: number; amount: number }[]>([]);
  const xpPopupIdRef = useRef(0);
  const [dailyLimitReached, setDailyLimitReached] = useState(false);
  const [dailyFlashcardXp, setDailyFlashcardXp] = useState<number | null>(null);
  const [dailyFlashcardXpLimit, setDailyFlashcardXpLimit] = useState<number>(300);
  const limitNotifiedRef = useRef(false);

  // Track cards already rated against the backend in this session so requeued "Again" cards aren't double-submitted
  const reviewedOnServerRef = useRef<Set<string>>(new Set());
  const reviewQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingReviewsCountRef = useRef<number>(0);
  const sessionVersionRef = useRef<number>(0);

  // Generate more modal state
  const [genModalOpen, setGenModalOpen] = useState(false);
  const [requestedCount, setRequestedCount] = useState<number>(10);
  const [selectedTopicRef, setSelectedTopicRef] = useState<string>("");
  const [isGenerating, setIsGenerating] = useState(false);

  // Load enrolled courses and open directly on the last selected course
  useEffect(() => {
    let active = true;
    const loadUserCourses = async () => {
      let enrolled: Course[] = [];
      try {
        const remote = await browseService.getEnrolledCourses();
        enrolled = remote || [];
      } catch {
        enrolled = getUserCourses();
      }
      if (enrolled.length === 0) {
        enrolled = getUserCourses();
      }
      if (!active) return;

      setCourses(enrolled);
      setHasCourses(enrolled.length > 0);
      if (enrolled.length > 0) {
        const prefix = getUserStoragePrefix();
        let savedId: string | null = null;
        try {
          savedId = localStorage.getItem(`sg-${prefix}-selected-flashcards-course-id`);
        } catch {}
        const activeCourse = getActiveCourse();
        const initial =
          (savedId ? enrolled.find((c) => String(c.id) === String(savedId)) : undefined) ||
          (activeCourse?.id ? enrolled.find((c) => String(c.id) === String(activeCourse.id)) : undefined) ||
          enrolled[0]!;
        await handleSelectCourse(initial);
      }
    };

    loadUserCourses();
    return () => {
      active = false;
    };
  }, []);

  const refreshDeckMeta = useCallback(async (activeKitId: string, loadedCards: FlashcardItem[]) => {
    const [progRes, dueRes] = await Promise.allSettled([
      studyService.getProgress(activeKitId),
      studyService.getDueCards(activeKitId, 200),
    ]);

    if (progRes.status === "fulfilled" && progRes.value) {
      setDeckProgress(progRes.value);
    }

    if (dueRes.status === "fulfilled" && Array.isArray(dueRes.value)) {
      const dueOrder = new Map<string, number>();
      dueRes.value.forEach((d: any, idx: number) => {
        if (d?.cardId) dueOrder.set(String(d.cardId), idx);
      });

      const sorted = [...loadedCards]
        .map((c) => ({ ...c, isDue: dueOrder.has(c.id) }))
        .sort((a, b) => {
          const aDue = dueOrder.has(a.id);
          const bDue = dueOrder.has(b.id);
          if (aDue && !bDue) return -1;
          if (!aDue && bDue) return 1;
          if (aDue && bDue) return (dueOrder.get(a.id) ?? 0) - (dueOrder.get(b.id) ?? 0);
          return 0;
        });
      return sorted;
    }
    return loadedCards;
  }, []);

  // Load flashcards strictly scoped by courseId (no fuzzy name matching or global fallback)
  const handleSelectCourse = async (course: Course) => {
    setLoadingDeck(true);
    setSelectedCourse(course);
    setKitId(null);
    setDeckProgress(null);
    setCardIndex(0);
    setFlip(false);
    setSessionCompleted(false);
    setGenieCheer(null);
    setCorrectStreak(0);
    setBestStreak(0);
    setSessionStats({ again: 0, hard: 0, good: 0, easy: 0, totalPoints: 0 });
    reviewedOnServerRef.current = new Set();
    sessionVersionRef.current += 1;

    let courseCards: FlashcardItem[] = [];
    let resolvedKitId: string | null = null;
    const isRealId = course.id && !String(course.id).startsWith("c-") && !String(course.id).startsWith("course-");

    // 1. Load persisted study kits from server scoped by courseId
    if (isRealId) {
      try {
        const serverKits = await studyService.getStudyKits(course.id);
        if (Array.isArray(serverKits) && serverKits.length > 0) {
          const primaryKit = serverKits.find((sk: any) =>
            (sk.topics || []).some((t: any) => Array.isArray(t.flashcards) && t.flashcards.length > 0)
          ) || serverKits[0];
          resolvedKitId = primaryKit?.kitId || null;
          if (primaryKit?.topics) {
            primaryKit.topics.forEach((tk: any) => {
              (tk.flashcards || []).forEach((fc: any) => {
                if (fc.front && !courseCards.some((c) => c.id === fc.cardId)) {
                  courseCards.push({
                    id: fc.cardId,
                    q: fc.front,
                    a: fc.back,
                    chapter: tk.chapterTitle || course.name,
                  });
                }
              });
            });
          }
        }
      } catch {}
    }

    // 2. Fallback strictly by courseId in user-scoped cache (no fuzzy name matching, no global sg-active-cards)
    if (courseCards.length === 0) {
      const allKits = getUserTaskKits();
      const exactKey = `course-${String(course.id)}`;
      const courseKit = allKits[exactKey];
      if (courseKit?.flashcards && Array.isArray(courseKit.flashcards)) {
        if (courseKit.kitId && !String(courseKit.kitId).startsWith("kit-") && !String(courseKit.kitId).startsWith("local-")) {
          resolvedKitId = courseKit.kitId;
        }
        courseKit.flashcards.forEach((f: any, idx: number) => {
          courseCards.push({
            id: f.cardId || f.id || `${exactKey}-${idx}`,
            q: f.q || f.front || f.question,
            a: f.a || f.back || f.answer,
            chapter: f.chapter || course.name,
          });
        });
      }
    }

    setKitId(resolvedKitId);

    if (resolvedKitId && courseCards.length > 0) {
      courseCards = await refreshDeckMeta(resolvedKitId, courseCards);
    }

    const targetSessionLimit = Math.min(25, Math.max(1, requestedCount || 10));
    setCards(courseCards.slice(0, targetSessionLimit));
    setLoadingDeck(false);

    if (!course.topics || course.topics.length === 0) {
      if (isRealId) {
        try {
          const freshTopics = await browseService.getCourseTopics(course.id);
          if (freshTopics && freshTopics.length > 0) {
            setSelectedCourse({ ...course, topics: freshTopics });
          }
        } catch {}
      }
    }
  };

  const handleChangeCourse = (nextCourseId: string) => {
    const nextCourse = courses.find((c) => String(c.id) === String(nextCourseId));
    if (!nextCourse) return;
    try {
      const prefix = getUserStoragePrefix();
      localStorage.setItem(`sg-${prefix}-selected-flashcards-course-id`, String(nextCourse.id));
    } catch {}
    setPhase("intro");
    handleSelectCourse(nextCourse);
  };

  const speakText = useCallback(
    (text?: string) => {
      const res = audio.speakText(text);
      if (res.warning) {
        toast.warning(res.warning);
      }
    },
    [audio]
  );

  const handleFlipCard = useCallback(() => {
    setFlip((f) => !f);
    audio.playEffect("flip");
  }, [audio]);

  const triggerXpPopup = useCallback((amount: number) => {
    if (amount <= 0) return;
    const id = ++xpPopupIdRef.current;
    setXpPopups((prev) => [...prev, { id, amount }]);
    setTimeout(() => {
      setXpPopups((prev) => prev.filter((p) => p.id !== id));
    }, 1100);
  }, []);

  const handleRate = useCallback((r: Sm2Rating) => {
    const currentCard = cards[cardIndex];
    if (!currentCard) return;

    const ratingKey = r.toLowerCase() as "again" | "hard" | "good" | "easy";
    const activeKitId = kitId;
    const cardId = currentCard.id;
    const shouldSyncServer = Boolean(
      activeKitId && cardId && (r === "AGAIN" || !reviewedOnServerRef.current.has(cardId))
    );

    setSlideDir(1);
    setFlip(false);
    audio.cancelSpeech();

    if (r === "GOOD" || r === "EASY") {
      const nextStreak = correctStreak + 1;
      setCorrectStreak(nextStreak);
      setBestStreak((prev) => Math.max(prev, nextStreak));
      audio.playEffect(nextStreak >= 3 ? "streak" : "correct");
      if (nextStreak >= 5) {
        setGenieCheer(`🔥 ${nextStreak} in a row! You're unstoppable!`);
      } else if (nextStreak >= 3) {
        setGenieCheer(`🔥 ${nextStreak}-card streak! Keep that momentum!`);
      } else {
        setGenieCheer("Nice! You knew that one ✨");
      }
    } else {
      setCorrectStreak(0);
      audio.playEffect("wrong");
      setGenieCheer("No worries — repetition builds lasting memory 💪");
    }

    setSessionStats((prev) => ({
      ...prev,
      [ratingKey]: (prev[ratingKey] || 0) + 1,
    }));

    if (shouldSyncServer && currentCard.isDue) {
      setDeckProgress((prev) =>
        prev ? { ...prev, dueToday: Math.max(0, prev.dueToday - 1) } : prev
      );
    }

    if (r === "AGAIN") {
      // Requeue "Again" cards at the end of the current session queue
      setCards((prev) => [...prev, { ...currentCard, isDue: false, requeued: true }]);
      setCardIndex((prev) => prev + 1);
      toast.info("Card requeued for later in this session.");
    } else if (cardIndex + 1 < cards.length) {
      setCardIndex((prev) => prev + 1);
    } else {
      setSessionCompleted(true);
      audio.playEffect("victory");
      toast.success("Deck completed! Fantastic job! 🎉");
    }

    if (shouldSyncServer && activeKitId) {
      if (r !== "AGAIN") {
        reviewedOnServerRef.current.add(cardId);
      }
      const capturedSession = sessionVersionRef.current;
      pendingReviewsCountRef.current += 1;

      reviewQueueRef.current = reviewQueueRef.current
        .then(async () => {
          try {
            const res = await studyService.reviewCards(activeKitId, [{ cardId, rating: r }]);
            const actualEarned = res.xpEarned ?? 0;
            if (sessionVersionRef.current === capturedSession) {
              if (actualEarned > 0) {
                setSessionStats((prev) => ({
                  ...prev,
                  totalPoints: prev.totalPoints + actualEarned,
                }));
                triggerXpPopup(actualEarned);
              }
              if (typeof res.dailyFlashcardXp === "number") {
                setDailyFlashcardXp(res.dailyFlashcardXp);
              }
              if (typeof res.dailyFlashcardXpLimit === "number") {
                setDailyFlashcardXpLimit(res.dailyFlashcardXpLimit);
              }
              if (res.dailyLimitReached) {
                setDailyLimitReached(true);
                if (!limitNotifiedRef.current) {
                  limitNotifiedRef.current = true;
                  toast.info(
                    `Daily flashcard XP limit (${res.dailyFlashcardXpLimit ?? 300} XP) reached! Feel free to keep studying.`
                  );
                }
              }
              if (res.newlyUnlockedBadges && res.newlyUnlockedBadges.length > 0) {
                celebrateBadges(res.newlyUnlockedBadges);
              }
            }
          } catch {
            if (r !== "AGAIN") {
              reviewedOnServerRef.current.delete(cardId);
            }
          } finally {
            pendingReviewsCountRef.current = Math.max(0, pendingReviewsCountRef.current - 1);
          }

          if (pendingReviewsCountRef.current === 0) {
            const [progRes] = await Promise.allSettled([
              studyService.getProgress(activeKitId),
              refreshGamification(),
            ]);
            if (
              progRes.status === "fulfilled" &&
              progRes.value &&
              sessionVersionRef.current === capturedSession
            ) {
              setDeckProgress(progRes.value);
            }
          }
        })
        .catch(() => {});
    }
  }, [cards, cardIndex, kitId, refreshGamification, correctStreak, audio, triggerXpPopup, celebrateBadges]);

  // Lightweight canvas confetti when deck session completes
  useEffect(() => {
    if (!sessionCompleted || prefersReduced) return;
    const canvas = confettiCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    canvas.width = canvas.offsetWidth || 640;
    canvas.height = canvas.offsetHeight || 420;

    const colors = ["#4F46E5", "#7C3AED", "#10B981", "#F59E0B", "#FBBF24", "#06B6D4"];
    const pieces = Array.from({ length: 70 }, () => ({
      x: Math.random() * canvas.width,
      y: -Math.random() * canvas.height * 0.5,
      w: 6 + Math.random() * 6,
      h: 4 + Math.random() * 5,
      vx: (Math.random() - 0.5) * 3.5,
      vy: 2.2 + Math.random() * 3.2,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.18,
      color: colors[Math.floor(Math.random() * colors.length)]!,
    }));

    let rafId = 0;
    let tick = 0;
    const render = () => {
      tick += 1;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      pieces.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      });
      if (tick < 130) {
        rafId = window.requestAnimationFrame(render);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [sessionCompleted, prefersReduced]);

  // Keyboard shortcuts: Space to flip, 1-4 to rate when flipped
  useEffect(() => {
    if (phase !== "study" || !selectedCourse || cards.length === 0 || sessionCompleted || genModalOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === "Space" || e.key === " ") {
        e.preventDefault();
        handleFlipCard();
        return;
      }

      if (!flip) return;
      if (e.key === "1") {
        e.preventDefault();
        handleRate("AGAIN");
      } else if (e.key === "2") {
        e.preventDefault();
        handleRate("HARD");
      } else if (e.key === "3") {
        e.preventDefault();
        handleRate("GOOD");
      } else if (e.key === "4") {
        e.preventDefault();
        handleRate("EASY");
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedCourse, cards.length, sessionCompleted, genModalOpen, flip, handleRate, handleFlipCard]);

  const handleRestartDeck = () => {
    setCardIndex(0);
    setSlideDir(1);
    setFlip(false);
    setSessionCompleted(false);
    setCorrectStreak(0);
    setBestStreak(0);
    setGenieCheer(null);
    setSessionStats({ again: 0, hard: 0, good: 0, easy: 0, totalPoints: 0 });
    reviewedOnServerRef.current = new Set();
    sessionVersionRef.current += 1;
    toast.info("Deck reset. Starting fresh session! ✨");
  };

  // Generate flashcards on demand for the selected course
  const handleGenerateCourseCards = async () => {
    if (!selectedCourse) return;
    if (!isCourseMaterialUploaded(selectedCourse) || !selectedCourse.topics || selectedCourse.topics.length === 0) {
      toast.warning(`Cannot generate flashcards: Please upload the course syllabus for "${selectedCourse.name}" first.`);
      setIsGenerating(false);
      return;
    }
    setIsGenerating(true);

    try {
      const sanitizedCount = Math.min(25, Math.max(1, requestedCount));
      const isAllTopics = !selectedTopicRef;
      const selectedTopic = selectedCourse.topics.find((t) => String(t.id) === selectedTopicRef);
      const targetTopics =
        isAllTopics || !selectedTopic ? selectedCourse.topics : [selectedTopic];
      const flashcardsPerTopic = isAllTopics
        ? Math.max(1, Math.ceil(sanitizedCount / targetTopics.length))
        : sanitizedCount;

      const payload = {
        course_id: typeof selectedCourse.id === "number" ? selectedCourse.id : undefined,
        course_name: selectedCourse.name,
        quiz_type: "MIXED",
        topics: targetTopics.map((topicObj, idx) => {
          const chapterTitle = topicObj?.name || `${selectedCourse.name} - Core Concepts`;
          const rawExcerpt =
            topicObj?.contentExcerpt ||
            (topicObj?.subtopics?.length ? topicObj.subtopics.join(", ") : undefined);
          const sourceExcerpt = rawExcerpt ? rawExcerpt.slice(0, 18000) : undefined;
          return {
            ref: topicObj?.id ? String(topicObj.id) : String(idx + 1),
            chapter_title: chapterTitle,
            subtopics: topicObj?.subtopics || [chapterTitle],
            source_excerpt: sourceExcerpt,
            is_heavily_tested: false,
            is_hard: false,
          };
        }),
        flashcards_per_topic: flashcardsPerTopic,
        questions_per_topic: 5,
      };

      const hasAnyReadableText = payload.topics.some(
        (t) => Boolean(t.source_excerpt?.trim()) || (t.subtopics && t.subtopics.length > 0)
      );
      if (!hasAnyReadableText) {
        toast.error("No readable chapter text found. Please upload or re-parse your syllabus first.");
        setIsGenerating(false);
        return;
      }

      let newFlashcards: FlashcardItem[] = [];
      let serverKitId: string | null = null;

      try {
        const res = await fetchApi<any>("/api/v1/study-kits/generate", {
          method: "POST",
          body: JSON.stringify(payload),
        });

        serverKitId = res?.data?.kitId || null;
        const responseTopics = Array.isArray(res?.data?.topics) ? res.data.topics : [];
        if (responseTopics.length > 0) {
          const perTopicLists: FlashcardItem[][] = responseTopics.map((tk: any, tIdx: number) => {
            const matchedTopic =
              targetTopics.find((t) => String(t.id) === String(tk.ref)) || targetTopics[tIdx];
            const chTitle = tk.chapterTitle || matchedTopic?.name || `${selectedCourse.name} - Core Concepts`;
            return (tk.flashcards || []).map((f: any, idx: number) => ({
              id: f.cardId || f.id || `gen-${Date.now()}-${tIdx}-${idx}`,
              q: f.front || f.q || f.question,
              a: f.back || f.a || f.answer,
              chapter: chTitle,
            }));
          });

          // Interleave across topics when generating for All Topics so every chapter is represented
          const maxLen = Math.max(0, ...perTopicLists.map((list) => list.length));
          for (let i = 0; i < maxLen && newFlashcards.length < sanitizedCount; i++) {
            for (const list of perTopicLists) {
              const item = list[i];
              if (item && newFlashcards.length < sanitizedCount) {
                newFlashcards.push(item);
              }
            }
          }
        }
      } catch (err: any) {
        console.warn("Flashcard generation request failed:", err);
        const msg = err instanceof Error ? err.message : String(err || "");
        const status = err?.status;
        if (status === 401 || status === 403) {
          toast.error("Your session has expired. Please sign in again.");
        } else if (status === 502 || status === 503 || status === 504 || /timeout|unavailable|demand|ai engine/i.test(msg)) {
          toast.error("AI service is temporarily unavailable. Please try again in a moment.");
        } else if (msg) {
          toast.error(msg);
        } else {
          toast.error("Failed to generate flashcards due to a server error.");
        }
        setIsGenerating(false);
        return;
      }

      if (newFlashcards.length === 0) {
        toast.error("No flashcards were returned. Please ensure the syllabus contains readable chapter text.");
        setIsGenerating(false);
        return;
      }

      const prefix = getUserStoragePrefix();
      const allKits = getUserTaskKits();
      const kitKey = `course-${String(selectedCourse.id)}`;
      allKits[kitKey] = {
        kitId: serverKitId,
        courseId: selectedCourse.id,
        flashcards: newFlashcards,
        quiz: [],
      };
      saveUserTaskKits(allKits);
      if (serverKitId) {
        localStorage.setItem(`sg-${prefix}-course-kit-${selectedCourse.id}`, serverKitId);
        setKitId(serverKitId);
        newFlashcards = await refreshDeckMeta(serverKitId, newFlashcards);
      }

      reviewedOnServerRef.current = new Set();
    sessionVersionRef.current += 1;
      newFlashcards = newFlashcards.slice(0, sanitizedCount);
      setCards(newFlashcards);
      setCardIndex(0);
      setSlideDir(1);
      setFlip(false);
      setSessionCompleted(false);
      setCorrectStreak(0);
      setBestStreak(0);
      setGenieCheer(null);
      setSessionStats({ again: 0, hard: 0, good: 0, easy: 0, totalPoints: 0 });
      setGenModalOpen(false);
      toast.success(`Generated ${newFlashcards.length} active-recall flashcards! ✨`);
    } catch {
      toast.error("Failed to generate flashcards.");
    } finally {
      setIsGenerating(false);
    }
  };

  if (hasCourses === null) {
    return (
      <div className="mx-auto max-w-2xl">
        <Card className="flex flex-col items-center justify-center rounded-2xl border border-border/70 py-16 text-center shadow-soft">
          <Loader2 className="mb-3 h-8 w-8 animate-spin text-primary" />
          <p className="text-sm font-semibold text-muted-foreground">Loading flashcards...</p>
        </Card>
      </div>
    );
  }

  if (courses.length === 0 || !selectedCourse) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageTitle
          title="Today's Flashcards"
          sub="Practice active-recall flashcards with spaced repetition."
        />
        <Card className="flex flex-col items-center justify-center rounded-2xl border border-border/70 py-16 text-center shadow-soft">
          <div className="mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-amber-500/10 text-amber-500 ring-4 ring-amber-500/20">
            <Lock className="h-8 w-8" />
          </div>
          <Genie pose="low" className="mb-4 h-24 w-24" />
          <h2 className="text-2xl font-semibold text-foreground">No Courses Added Yet</h2>
          <p className="mt-2 max-w-md text-sm text-muted-foreground">
            Enroll in a course or upload your syllabus slides to generate personalized active-recall flashcards.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button variant="magic" size="lg" asChild>
              <Link to="/courses">
                <Plus className="mr-2 h-4 w-4" /> Add a Course
              </Link>
            </Button>
            <Button variant="outline" size="lg" asChild>
              <Link to="/dashboard">Back to Dashboard</Link>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const currentCard = cards[cardIndex] || cards[0];
  const courseTheme = getCourseTheme(selectedCourse.name);
  const CourseIcon = courseTheme.Icon;
  const chapterLabel = currentCard?.chapter || selectedCourse.topics?.[0]?.name || "All chapters";
  const estimatedMinutes = Math.max(1, Math.ceil((cards.length || 10) * 0.5));
  const courseHasContent = isCourseMaterialUploaded(selectedCourse);

  return (
    <div className="mx-auto max-w-2xl">
      {phase === "intro" && !sessionCompleted ? (
        <FlashcardIntro
          userName={user?.fullName || "Scholar"}
          courseName={selectedCourse.name}
          chapterLabel={chapterLabel}
          courses={courses}
          selectedCourseId={String(selectedCourse.id)}
          onChangeCourse={handleChangeCourse}
          cardCount={cards.length}
          dueCount={deckProgress?.dueToday ?? 0}
          estimatedMinutes={estimatedMinutes}
          streak={streak}
          xp={points}
          muted={muted}
          isLoading={loadingDeck}
          courseHasContent={courseHasContent}
          onOpenGenerateModal={() => {
            if (!courseHasContent) {
              toast.warning(`Cannot generate flashcards: Please upload the course syllabus for "${selectedCourse.name}" first.`);
              return;
            }
            setGenModalOpen(true);
          }}
          onToggleMute={toggleMute}
          onPlayClick={() => audio.playEffect("click")}
          onStart={() => {
            audio.playEffect("click");
            setPhase("study");
          }}
        />
      ) : (
        <>
          <PageTitle
            title={<bdi>{selectedCourse.name}</bdi>}
            sub={<bdi>{currentCard?.chapter || "Active Recall Flashcards"}</bdi>}
            right={
              <div className="flex items-center gap-2">
                {correctStreak >= 2 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-600 dark:text-amber-300">
                    <Flame className="h-3.5 w-3.5" />
                    <span>🔥 {correctStreak} in a row!</span>
                  </span>
                )}
                <SoundToggle muted={muted} onToggle={toggleMute} />
                <FlashcardSoundSettings
                  activeLang={isRtlContent(flip ? currentCard?.a : currentCard?.q) ? "ar" : "en"}
                  audio={audio}
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1 text-xs font-semibold"
                  onClick={() => setPhase("intro")}
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Overview
                </Button>
              </div>
            }
          />

          {cards.length > 0 && !sessionCompleted && (
            <div className="mb-4 h-2.5 overflow-hidden rounded-full bg-muted">
              <div
                className={cn(
                  "h-full rounded-full bg-gradient-to-r transition-all duration-300",
                  courseTheme.gradientBg
                )}
                style={{ width: `${((cardIndex + 1) / cards.length) * 100}%` }}
              />
            </div>
          )}

          {!courseHasContent ? (
            <Card className="flex flex-col items-center justify-center py-16 px-6 text-center border-amber-500/40 bg-gradient-to-b from-amber-500/5 to-transparent shadow-soft">
              <div className="mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 ring-4 ring-amber-500/10">
                <AlertTriangle className="h-8 w-8" />
              </div>
              <h2 className="text-xl font-bold text-foreground">Course Syllabus Not Uploaded</h2>
              <p className="mt-2 max-w-md text-xs text-muted-foreground leading-relaxed">
                Active-recall flashcards cannot be generated without syllabus material. Please upload your course syllabus or lecture slides for <strong>{selectedCourse.name}</strong> to automatically extract topics and unlock flashcards.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <Button variant="magic" size="default" asChild className="gap-2 font-bold shadow-soft">
                  <Link to="/courses">
                    <Upload className="h-4 w-4" /> Upload Course Material
                  </Link>
                </Button>
                <Button variant="outline" size="default" onClick={() => setPhase("intro")}>
                  Back to Overview
                </Button>
              </div>
            </Card>
          ) : cards.length === 0 ? (
            <Card className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
              <Genie pose="mid" className="mb-4 h-24 w-24" />
              <h2 className="text-xl font-semibold text-foreground">No Flashcards Generated Yet</h2>
              <p className="mt-1 max-w-sm text-sm">
                Generate your first active-recall deck for this course based on its chapters and content.
              </p>
              <Button
                variant="magic"
                className="mt-6 gap-2"
                onClick={() => setGenModalOpen(true)}
              >
                <Sparkles className="h-4 w-4" /> Generate Flashcards Now
              </Button>
            </Card>
          ) : sessionCompleted ? (
            <Card className="relative overflow-hidden flex flex-col items-center justify-center py-12 px-6 text-center shadow-soft border-primary/30 bg-card">
              <canvas
                ref={confettiCanvasRef}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 h-full w-full"
              />
              <div className="relative mb-4">
                <div className="absolute -inset-2 rounded-full bg-primary/20 blur-xl animate-pulse" />
                <Genie pose="high" className="relative h-24 w-24 animate-bounce" />
              </div>

              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 mb-3">
                <CheckCircle2 className="h-3.5 w-3.5" /> Deck Completed
              </div>

              <h2 className="font-display text-2xl sm:text-3xl font-bold text-foreground">
                Study Session Complete! 🎉
              </h2>
              <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
                You completed active-recall flashcards for <span className="font-semibold text-foreground">{selectedCourse.name}</span>.
              </p>
              {bestStreak >= 2 && (
                <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-600 dark:text-amber-400">
                  <Flame className="h-3.5 w-3.5" /> Best Streak: {bestStreak} cards in a row
                </div>
              )}

              <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full max-w-md">
                <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-center">
                  <div className="font-display text-xl font-bold text-primary">
                    +{sessionStats.totalPoints}
                  </div>
                  <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-tight">XP Earned</div>
                </div>
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-center">
                  <div className="font-display text-xl font-bold text-emerald-600 dark:text-emerald-400">
                    {sessionStats.easy + sessionStats.good}
                  </div>
                  <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-tight">Mastered</div>
                </div>
                <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-center">
                  <div className="font-display text-xl font-bold text-amber-600 dark:text-amber-400">
                    {sessionStats.hard}
                  </div>
                  <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-tight">Hard</div>
                </div>
                <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-3 text-center">
                  <div className="font-display text-xl font-bold text-rose-600 dark:text-rose-400">
                    {sessionStats.again}
                  </div>
                  <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-tight">Review Again</div>
                </div>
              </div>

              <div className="mt-8 flex flex-col sm:flex-row items-center gap-3 w-full max-w-md">
                <Button
                  variant="magic"
                  size="lg"
                  className="w-full gap-2 font-bold shadow-soft"
                  onClick={handleRestartDeck}
                >
                  <RotateCcw className="h-4 w-4" /> Review Deck Again
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  className="w-full gap-2 font-semibold"
                  onClick={() => {
                    setSessionCompleted(false);
                    setPhase("intro");
                  }}
                >
                  <ArrowLeft className="h-4 w-4" /> Deck Overview
                </Button>
              </div>

              <div className="mt-4 flex items-center justify-center gap-3">
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs text-muted-foreground hover:text-primary gap-1"
                  asChild
                >
                  <Link to="/quiz">
                    <Brain className="h-3.5 w-3.5" /> Practice Quiz →
                  </Link>
                </Button>
                <span className="text-muted-foreground/40">•</span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs text-muted-foreground hover:text-primary gap-1"
                  onClick={() => setGenModalOpen(true)}
                >
                  <Sparkles className="h-3.5 w-3.5" /> Generate More Cards
                </Button>
              </div>
            </Card>
          ) : (
            <>
              <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl border border-border/70 bg-card/95 px-4 py-2.5 shadow-soft backdrop-blur-sm">
                <div className="flex min-w-0 items-center gap-2">
                  <div
                    className={cn(
                      "grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br text-white shadow-2xs",
                      courseTheme.gradientBg
                    )}
                  >
                    <CourseIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  </div>
                  <span className="truncate text-xs font-bold text-foreground sm:text-sm">
                    <bdi>{selectedCourse.name}</bdi>
                  </span>
                  {currentCard?.isDue && (
                    <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary shrink-0">
                      Due Now
                    </span>
                  )}
                  {currentCard?.requeued && (
                    <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-600 dark:text-rose-400 shrink-0">
                      Requeued
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">
                    Card {cardIndex + 1} of {cards.length}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                    onClick={handleRestartDeck}
                  >
                    <RotateCcw className="h-3 w-3" /> Reset
                  </Button>
                </div>
              </div>

              {deckProgress && (
                <div className="mb-4 grid grid-cols-4 gap-2 text-center" data-testid="deck-progress-counts">
                  <div className="rounded-xl border border-border/60 bg-card/80 px-2 py-2">
                    <div className="font-display text-base font-bold text-blue-600 dark:text-blue-400">{deckProgress.newCards}</div>
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">New</div>
                  </div>
                  <div className="rounded-xl border border-border/60 bg-card/80 px-2 py-2">
                    <div className="font-display text-base font-bold text-amber-600 dark:text-amber-400">{deckProgress.learningCards}</div>
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">Learning</div>
                  </div>
                  <div className="rounded-xl border border-border/60 bg-card/80 px-2 py-2">
                    <div className="font-display text-base font-bold text-emerald-600 dark:text-emerald-400">{deckProgress.matureCards}</div>
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">Mature</div>
                  </div>
                  <div className="rounded-xl border border-primary/30 bg-primary/5 px-2 py-2">
                    <div className="font-display text-base font-bold text-primary">{deckProgress.dueToday}</div>
                    <div className="text-[10px] font-bold uppercase text-primary/80">Due Today</div>
                  </div>
                </div>
              )}

          {dailyLimitReached && (
            <div
              data-testid="flashcard-daily-limit-banner"
              className="mb-4 flex items-center justify-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs font-semibold text-amber-700 dark:text-amber-300"
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              <span>
                Daily flashcard XP limit ({dailyFlashcardXp ?? dailyFlashcardXpLimit}/{dailyFlashcardXpLimit} XP) reached! You can keep studying to strengthen your memory.
              </span>
            </div>
          )}

          {genieCheer && (
            <div className="mb-4 flex items-center justify-center gap-2 rounded-xl border border-primary/20 bg-primary/5 px-3 py-2 text-xs font-semibold text-foreground animate-in fade-in duration-200">
              <Genie pose={correctStreak >= 2 ? "high" : "mid"} className="h-7 w-7 shrink-0" showAura={false} />
              <span>{genieCheer}</span>
            </div>
          )}

          <div className="relative [perspective:1200px]">
            <div className="pointer-events-none absolute -top-5 left-1/2 z-20 -translate-x-1/2">
              <AnimatePresence>
                {xpPopups.map((popup) => (
                  <motion.div
                    key={popup.id}
                    data-testid="flashcard-xp-popup"
                    initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 12, scale: 0.8 }}
                    animate={{ opacity: 1, y: -18, scale: 1.05 }}
                    exit={{ opacity: 0, y: -38, scale: 0.95 }}
                    transition={{ duration: prefersReduced ? 0.15 : 0.75, ease: "easeOut" }}
                    className="inline-flex items-center gap-1 rounded-full bg-gradient-gold px-3.5 py-1 text-xs font-extrabold text-gold-foreground shadow-soft"
                  >
                    <Sparkles className="h-3.5 w-3.5" />+{popup.amount} XP
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
            <motion.div
              key={`${currentCard?.id ?? "card"}-${cardIndex}`}
              role="button"
              tabIndex={0}
              onClick={handleFlipCard}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleFlipCard();
                }
              }}
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0.25, x: slideDir * 32, rotateY: 0 }}
              animate={{ opacity: 1, x: 0, rotateY: flip ? 180 : 0 }}
              transition={{
                opacity: { duration: 0.18 },
                x: { duration: 0.22, ease: "easeOut" },
                rotateY: { duration: prefersReduced ? 0 : 0.45, ease: [0.22, 1, 0.36, 1] },
              }}
              className="relative h-80 w-full preserve-3d cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-3xl"
            >
                <div
                  dir={isRtlContent(currentCard?.q) ? "rtl" : "ltr"}
                  className="absolute inset-0 flex flex-col items-center justify-center rounded-3xl border bg-card p-8 sm:p-10 shadow-soft backface-hidden text-center"
                >
                  <button
                    type="button"
                    aria-label="Read question aloud"
                    title="Read question aloud"
                    onClick={(e) => {
                      e.stopPropagation();
                      speakText(currentCard?.q);
                    }}
                    className="absolute top-4 end-4 inline-flex h-9 w-9 items-center justify-center rounded-full border border-border/70 bg-muted/60 text-muted-foreground transition hover:bg-primary/10 hover:text-primary hover:border-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <Volume2 className="h-4 w-4" />
                  </button>
                  <span className="mb-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    QUESTION
                  </span>
                  <p className="font-display text-xl sm:text-3xl font-medium text-foreground leading-relaxed overflow-y-auto max-h-44">
                    {currentCard?.q}
                  </p>
                  <span className="mt-6 text-xs text-muted-foreground font-semibold">
                    Click / Tap or press <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px]">Space</kbd> to flip
                  </span>
                </div>
                <div
                  dir={isRtlContent(currentCard?.a) ? "rtl" : "ltr"}
                  className="absolute inset-0 flex flex-col items-center justify-center rounded-3xl bg-gradient-magic p-8 sm:p-10 text-primary-foreground shadow-glow backface-hidden [transform:rotateY(180deg)] text-center overflow-y-auto"
                >
                  <button
                    type="button"
                    aria-label="Read answer aloud"
                    title="Read answer aloud"
                    onClick={(e) => {
                      e.stopPropagation();
                      speakText(currentCard?.a);
                    }}
                    className="absolute top-4 end-4 inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-white/15 text-primary-foreground transition hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <Volume2 className="h-4 w-4" />
                  </button>
                  <span className="mb-4 text-xs font-bold uppercase tracking-wider opacity-85">
                    ANSWER & EXPLANATION
                  </span>
                  <p className="font-display text-lg sm:text-xl font-medium leading-relaxed">
                    {currentCard?.a}
                  </p>
                </div>
              </motion.div>
          </div>

          <div className="mt-4 flex items-center justify-between px-1">
            <Button
              variant="ghost"
              size="sm"
              disabled={cardIndex === 0}
              onClick={() => {
                setSlideDir(-1);
                setFlip(false);
                if (typeof window !== "undefined" && "speechSynthesis" in window) {
                  try {
                    window.speechSynthesis.cancel();
                  } catch {}
                }
                setCardIndex((prev) => Math.max(0, prev - 1));
              }}
              className="gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Previous Card
            </Button>

            <span className="text-xs font-semibold text-muted-foreground">
              Card {cardIndex + 1} of {cards.length}
            </span>

            <Button
              variant="ghost"
              size="sm"
              disabled={cardIndex >= cards.length - 1}
              onClick={() => {
                setSlideDir(1);
                setFlip(false);
                if (typeof window !== "undefined" && "speechSynthesis" in window) {
                  try {
                    window.speechSynthesis.cancel();
                  } catch {}
                }
                setCardIndex((prev) => Math.min(cards.length - 1, prev + 1));
              }}
              className="gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              Next Card <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          <div className={cn("mt-4 grid grid-cols-4 gap-3 transition", !flip && "pointer-events-none opacity-40")}>
            {ratings.map((r) => (
              <button
                key={r.label}
                type="button"
                disabled={!flip}
                onClick={() => handleRate(r.rating)}
                className={cn(
                  "rounded-2xl py-3 font-bold shadow-soft transition hover:-translate-y-0.5 relative",
                  r.cls
                )}
              >
                <span className="absolute right-2 top-1.5 text-[10px] font-mono opacity-75">{r.keyHint}</span>
                {r.label}
                <div className="text-xs font-semibold opacity-80">
                  {r.sub} · {r.xpLabel}
                </div>
              </button>
            ))}
          </div>
            </>
          )}
        </>
      )}

      <Dialog open={genModalOpen} onOpenChange={setGenModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-2 text-primary font-semibold text-xs tracking-wider uppercase">
              <Sparkles className="h-4 w-4" />
              <span>AI Flashcards Generator</span>
            </div>
            <DialogTitle className="text-lg font-bold tracking-tight">
              Generate Flashcards for {selectedCourse?.name}
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              Choose how many active-recall cards to create (up to 25 cards max). The AI reads the full chapter content.
            </DialogDescription>
            <p className="text-xs text-muted-foreground/85 pt-0.5">
              Cards will be generated in the same language as your chapter.
            </p>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {selectedCourse?.topics && selectedCourse.topics.length > 0 && (
              <div className="space-y-1.5">
                <Label className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                  Select Chapter / Topic
                </Label>
                <select
                  value={selectedTopicRef}
                  onChange={(e) => setSelectedTopicRef(e.target.value)}
                  className="w-full rounded-xl border border-border/70 bg-background px-3 py-2 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/40"
                >
                  <option value="">All Topics (Comprehensive Deck)</option>
                  {selectedCourse.topics.map((t, idx) => (
                    <option key={t.id || idx} value={String(t.id)}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="rounded-xl border border-border/70 bg-muted/40 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                  Card Quantity
                </Label>
                <div className="flex items-baseline gap-1">
                  <span className="text-2xl font-black text-primary font-mono">
                    {requestedCount}
                  </span>
                  <span className="text-xs font-semibold text-muted-foreground">/ 25 max</span>
                </div>
              </div>

              <Slider
                value={[requestedCount]}
                min={1}
                max={25}
                step={1}
                onValueChange={(vals) => setRequestedCount(vals[0] || 10)}
                className="py-1"
              />

              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] font-medium text-muted-foreground">Quick select:</span>
                <div className="flex items-center gap-1.5">
                  {[5, 10, 15, 20, 25].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setRequestedCount(cnt)}
                      className={cn(
                        "px-2.5 py-1 text-xs font-bold rounded-lg transition-all",
                        requestedCount === cnt
                          ? "bg-primary text-primary-foreground shadow-sm scale-105"
                          : "bg-background border border-border/60 hover:bg-muted text-muted-foreground"
                      )}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setGenModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="magic"
              className="gap-2"
              disabled={isGenerating}
              onClick={handleGenerateCourseCards}
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Generating...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Generate {requestedCount} Cards
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
