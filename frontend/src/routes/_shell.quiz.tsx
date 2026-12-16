import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  BookOpen,
  CheckCircle2,
  Flame,
  Loader2,
  Lock,
  Plus,
  XCircle,
} from "lucide-react";
import { Card, PageTitle } from "@/components/AppShell";
import { Genie } from "@/components/Genie";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { pageHead } from "@/lib/head";
import { fetchApi } from "@/lib/api/client";
import { browseService, studyService } from "@/lib/api/services";
import type { ClientQuizQuestion, Course, QuizQuestionResult, Topic } from "@/lib/api/types";
import { useApp } from "@/lib/app-state";
import {
  hasUserEnrolledCourses,
  isCourseMaterialUploaded,
  getUserCourses,
  getUserStoragePrefix,
  getActiveCourse,
  saveActiveCourse,
  saveQuizScore,
  getQuizScores,
  getLastQuizScore,
  type SavedQuizScore,
} from "@/lib/courses-util";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { QuizIntro } from "./-quiz/QuizIntro";
import {
  GenerateQuizDialog,
  MAX_QUIZ_QUESTIONS,
  clampQuizQuestionCount,
  formatChapterLabel,
  formatQuizDifficultyLabel,
  type GenerateQuizSubmitParams,
  type QuizDifficulty,
} from "./-quiz/GenerateQuizDialog";
import {
  formatQuizTypeLabel,
  type QuizQuestionType,
} from "./-quiz/QuizTypeSelector";
import { groupTopicsIntoChapters } from "@/lib/chapter-utils";
import { QuizCountdown } from "./-quiz/QuizCountdown";
import { QuizTimer } from "./-quiz/QuizTimer";
import { QuizResults } from "./-quiz/QuizResults";
import {
  clampTimedMinutes,
  DEFAULT_TIMED_MINUTES,
  type QuizMode,
  type TimedDuration,
} from "./-quiz/ModeSelector";
import { getCourseTheme } from "./-quiz/courseTheme";
import { SoundToggle } from "./-quiz/SoundToggle";
import { useSound } from "./-quiz/useSound";

type QuizPhase = "intro" | "countdown" | "playing" | "results";

const MODE_STORAGE_KEY = "sg-quiz-mode";
const DURATION_STORAGE_KEY = "sg-quiz-duration-minutes";

const CORRECT_MESSAGES = ["Nice one! 🎉", "You nailed it! 🔥", "Genius! 🧠"];
const WRONG_MESSAGES = [
  "Almost! Keep going 💪",
  "No worries, you'll get the next one!",
];

function readSavedMode(): QuizMode {
  try {
    return localStorage.getItem(MODE_STORAGE_KEY) === "relax" ? "relax" : "timed";
  } catch {
    return "timed";
  }
}

function readSavedDuration(): TimedDuration {
  try {
    const raw = localStorage.getItem(DURATION_STORAGE_KEY);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 1) {
        return clampTimedMinutes(parsed);
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_TIMED_MINUTES;
}

export const Route = createFileRoute("/_shell/quiz")({
  head: pageHead("Quiz", "Test yourself with active recall quizzes: multiple choice, true/false, and short answer."),
  component: Quiz,
});

interface QuestionItem {
  id: string;
  type?: "MCQ" | "TRUE_FALSE" | "SHORT_ANSWER" | string;
  q: string;
  options?: string[];
  chapter?: string | undefined;
}

interface AnswerSubmission {
  questionId: string;
  selectedOptionIndex?: number | null;
  answerText?: string | null;
  selfAssessedCorrect?: boolean | null;
}

interface CourseQuizOption {
  kitId: string;
  label: string;
  chapters?: string[] | undefined;
  language?: string | undefined;
  difficulty?: QuizDifficulty | undefined;
  questions: QuestionItem[];
}

function mapClientQuestion(q: ClientQuizQuestion): QuestionItem {
  const qType = (q.type || "MCQ").toUpperCase();
  return {
    id: q.questionId,
    type: qType,
    q: q.question,
    options: qType === "SHORT_ANSWER" ? [] : q.options || [],
    chapter: q.chapterTitle || undefined,
  };
}

function isRtlContent(text?: string, langHint?: string): boolean {
  if (langHint === "ar") return true;
  return Boolean(text && /[\u0600-\u06FF]/.test(text));
}

function inferQuizTypeFromQuestions(qs: QuestionItem[]): QuizQuestionType {
  if (qs.length === 0) return "MIXED";
  const types = new Set(qs.map((q) => (q.type || "MCQ").toUpperCase()));
  if (types.size > 1) return "MIXED";
  const only = Array.from(types)[0];
  if (only === "MCQ" || only === "TRUE_FALSE" || only === "SHORT_ANSWER") {
    return only;
  }
  return "MIXED";
}

function readCachedCourseQuiz(courseId: string, courseName?: string): CourseQuizOption | null {
  if (!courseId) return null;
  try {
    const prefix = getUserStoragePrefix();
    const raw = localStorage.getItem(`sg-${prefix}-course-quiz-${courseId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.questions) || parsed.questions.length === 0) return null;
    return {
      kitId: parsed.kitId || `local-${courseId}`,
      label: parsed.chapterTitle || courseName || "Course Quiz",
      chapters: Array.isArray(parsed.chapters) ? parsed.chapters : undefined,
      language: parsed.language,
      difficulty:
        parsed.difficulty === "EASY" || parsed.difficulty === "MEDIUM" || parsed.difficulty === "HARD"
          ? parsed.difficulty
          : undefined,
      questions: parsed.questions.slice(0, MAX_QUIZ_QUESTIONS),
    };
  } catch {
    return null;
  }
}

function Quiz() {
  const { refreshGamification, lang, streak, points, user, addPoints } = useApp();
  const prefersReduced = useReducedMotion();
  const { muted, toggleMute, play } = useSound();
  const [quizPhase, setQuizPhase] = useState<QuizPhase>("intro");
  const [generateDialogOpen, setGenerateDialogOpen] = useState<boolean>(false);
  const autoOpenedForCourseRef = useRef<string | null>(null);
  const [selectedQuizType, setSelectedQuizType] = useState<QuizQuestionType>("MIXED");
  const [selectedDifficulty, setSelectedDifficulty] = useState<QuizDifficulty>("MEDIUM");
  const [quizMode, setQuizMode] = useState<QuizMode | null>(null);
  const [timedDuration, setTimedDuration] = useState<TimedDuration>(readSavedDuration);
  const timedDurationRef = useRef<TimedDuration>(timedDuration);
  timedDurationRef.current = timedDuration;
  const [timeLeft, setTimeLeft] = useState<number>(() => readSavedDuration() * 60);
  const [currentStreak, setCurrentStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [fastBonusXp, setFastBonusXp] = useState(0);
  const [averageTimeSeconds, setAverageTimeSeconds] = useState<number | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState("");
  const questionStartRef = useRef<number>(Date.now());
  const questionDurationsRef = useRef<number[]>([]);

  const [hasCourses, setHasCourses] = useState<boolean | null>(null);
  const [loadingQuiz, setLoadingQuiz] = useState<boolean>(true);
  const [isGeneratingQuiz, setIsGeneratingQuiz] = useState<boolean>(false);
  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>("");
  const [courseTopics, setCourseTopics] = useState<Topic[]>([]);
  const [courseQuizzes, setCourseQuizzes] = useState<CourseQuizOption[]>([]);
  const [kitId, setKitId] = useState<string | null>(null);
  const [kitLang, setKitLang] = useState<string>(lang);
  const [allQuizQuestions, setAllQuizQuestions] = useState<QuestionItem[]>([]);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [isRetryWrongMode, setIsRetryWrongMode] = useState(false);
  const [i, setI] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const [shortInput, setShortInput] = useState("");
  const [shortSubmitted, setShortSubmitted] = useState(false);
  const [gradingQuestion, setGradingQuestion] = useState(false);
  const [questionResults, setQuestionResults] = useState<Record<string, QuizQuestionResult>>({});
  const [score, setScore] = useState(0);
  const [xpAwardedThisSession, setXpAwardedThisSession] = useState(0);
  const [answers, setAnswers] = useState<AnswerSubmission[]>([]);
  const [pastScores, setPastScores] = useState<SavedQuizScore[]>([]);
  const [lastSavedScore, setLastSavedScore] = useState<SavedQuizScore | null>(null);
  const isFinishingRef = useRef(false);
  const courseLoadSeqRef = useRef(0);

  const handleSelectMode = useCallback((nextMode: QuizMode) => {
    setQuizMode(nextMode);
    try {
      localStorage.setItem(MODE_STORAGE_KEY, nextMode);
    } catch {
      // ignore
    }
  }, []);

  const handleSelectDuration = useCallback((nextDuration: TimedDuration) => {
    const clamped = clampTimedMinutes(nextDuration);
    setTimedDuration(clamped);
    setTimeLeft(clamped * 60);
    try {
      localStorage.setItem(DURATION_STORAGE_KEY, String(clamped));
    } catch {
      // ignore
    }
  }, []);

  const resetSessionState = useCallback(
    (
      loadedQuestions: QuestionItem[],
      retryWrong: boolean,
      nextPhase?: QuizPhase
    ) => {
      setQuestions(loadedQuestions.slice(0, MAX_QUIZ_QUESTIONS));
      setIsRetryWrongMode(retryWrong);
      setI(0);
      setPick(null);
      setShortInput("");
      setShortSubmitted(false);
      setQuestionResults({});
      setScore(0);
      setXpAwardedThisSession(0);
      setAnswers([]);
      setCurrentStreak(0);
      setBestStreak(0);
      setFastBonusXp(0);
      setAverageTimeSeconds(null);
      setFeedbackBanner("");
      setTimeLeft(timedDurationRef.current * 60);
      questionDurationsRef.current = [];
      questionStartRef.current = Date.now();
      if (nextPhase) {
        setQuizPhase(nextPhase);
      }
      isFinishingRef.current = false;
    },
    []
  );

  const loadQuizForCourse = useCallback(
    async (courseObj: Course | null, seededKitId?: string | null) => {
      const seq = ++courseLoadSeqRef.current;
      const prefix = getUserStoragePrefix();
      const targetCourseId = courseObj?.id ? String(courseObj.id) : "";
      const options: CourseQuizOption[] = [];

      const isRealCourseId =
        targetCourseId &&
        !targetCourseId.startsWith("c-") &&
        !targetCourseId.startsWith("course-");

      let resolvedTopics: Topic[] = Array.isArray(courseObj?.topics) ? courseObj.topics : [];
      if (isRealCourseId && resolvedTopics.length === 0) {
        try {
          const fetched = await browseService.getCourseTopics(targetCourseId);
          if (Array.isArray(fetched) && fetched.length > 0) {
            resolvedTopics = fetched;
          }
        } catch {}
      }
      if (seq !== courseLoadSeqRef.current) return;
      setCourseTopics(resolvedTopics);

      if (isRealCourseId) {
        try {
          const kits = await studyService.getStudyKits(targetCourseId);
          if (Array.isArray(kits)) {
            kits.forEach((sk: any, idx: number) => {
              const qs: QuestionItem[] = [];
              const titles: string[] = [];
              (sk.topics || []).forEach((tk: any) => {
                if (tk.chapterTitle && !titles.includes(tk.chapterTitle)) {
                  titles.push(tk.chapterTitle);
                }
                (tk.quiz || []).forEach((q: ClientQuizQuestion) => {
                  qs.push(mapClientQuestion({ ...q, chapterTitle: tk.chapterTitle || q.chapterTitle }));
                });
              });
              if (qs.length > 0 && sk.kitId) {
                const cappedQs = qs.slice(0, MAX_QUIZ_QUESTIONS);
                options.push({
                  kitId: sk.kitId,
                  label: titles.length > 0 ? titles.join(", ") : `${courseObj?.name || "Course"} Quiz #${idx + 1}`,
                  language: sk.language,
                  questions: cappedQs,
                });
              }
            });
          }
        } catch {}
      }

      if (seq !== courseLoadSeqRef.current) return;

      // Per-course saved quiz metadata fallback
      if (options.length === 0 && targetCourseId) {
        try {
          const rawCourseQuiz = localStorage.getItem(`sg-${prefix}-course-quiz-${targetCourseId}`);
          if (rawCourseQuiz) {
            const parsed = JSON.parse(rawCourseQuiz);
            if (parsed?.kitId && !String(parsed.kitId).startsWith("kit-") && !String(parsed.kitId).startsWith("local-")) {
              const qs = await studyService.getQuizQuestions(parsed.kitId).catch(() => []);
              if (Array.isArray(qs) && qs.length > 0) {
                options.push({
                  kitId: parsed.kitId,
                  label: parsed.chapterTitle || courseObj?.name || "Course Quiz",
                  language: parsed.language,
                  difficulty:
                    parsed.difficulty === "EASY" || parsed.difficulty === "MEDIUM" || parsed.difficulty === "HARD"
                      ? parsed.difficulty
                      : undefined,
                  questions: qs.slice(0, MAX_QUIZ_QUESTIONS).map(mapClientQuestion),
                });
              }
            } else if (Array.isArray(parsed?.questions) && parsed.questions.length > 0) {
              options.push({
                kitId: parsed.kitId || `local-${targetCourseId}`,
                label: parsed.chapterTitle || courseObj?.name || "Course Quiz",
                language: parsed.language,
                difficulty:
                  parsed.difficulty === "EASY" || parsed.difficulty === "MEDIUM" || parsed.difficulty === "HARD"
                    ? parsed.difficulty
                    : undefined,
                questions: parsed.questions.slice(0, MAX_QUIZ_QUESTIONS),
              });
            }
          }
        } catch {}
      }

      if (seq !== courseLoadSeqRef.current) return;

      // Backward-compatible single kit fallback when no per-course kits are stored
      if (options.length === 0) {
        const savedKit = targetCourseId
          ? localStorage.getItem(`sg-${prefix}-course-kit-${targetCourseId}`)
          : localStorage.getItem(`sg-${prefix}-active-kit`) ||
            localStorage.getItem("sg-active-kit");
        const validServerKit =
          savedKit && !savedKit.startsWith("local-") && !savedKit.startsWith("kit-")
            ? savedKit
            : null;
        if (validServerKit) {
          try {
            const qs = await studyService.getQuizQuestions(validServerKit);
            if (Array.isArray(qs) && qs.length > 0) {
              options.push({
                kitId: validServerKit,
                label: courseObj?.name || "Chapter Quiz",
                language:
                  localStorage.getItem(`sg-${prefix}-active-kit-lang`) ||
                  localStorage.getItem("sg-active-kit-lang") ||
                  undefined,
                questions: qs.slice(0, MAX_QUIZ_QUESTIONS).map(mapClientQuestion),
              });
            }
          } catch {}
        }
      }

      if (seq !== courseLoadSeqRef.current) return;

      setCourseQuizzes(options);
      if (options.length > 0) {
        const first = options[0]!;
        const serverId = first.kitId && !first.kitId.startsWith("local-") ? first.kitId : null;
        if (seededKitId && first.kitId === seededKitId) {
          setKitId(serverId);
          if (first.language === "ar" || first.language === "en") {
            setKitLang(first.language);
          }
          setAllQuizQuestions(first.questions);
          return;
        }
        setKitId(serverId);
        if (first.language === "ar" || first.language === "en") {
          setKitLang(first.language);
        }
        setAllQuizQuestions(first.questions);
        const inferred = inferQuizTypeFromQuestions(first.questions);
        setSelectedQuizType(inferred);
        resetSessionState(first.questions, false);
      } else if (!seededKitId) {
        setKitId(null);
        setAllQuizQuestions([]);
        resetSessionState([], false);
      }
    },
    [resetSessionState]
  );

  useEffect(() => {
    const enrolledCourses = getUserCourses();
    const enrolled = hasUserEnrolledCourses();
    setHasCourses(enrolled);
    setPastScores(getQuizScores());
    setLastSavedScore(getLastQuizScore());

    const prefix = getUserStoragePrefix();
    const storedLang =
      localStorage.getItem(`sg-${prefix}-active-kit-lang`) ||
      localStorage.getItem("sg-active-kit-lang");
    if (storedLang === "ar" || storedLang === "en") {
      setKitLang(storedLang);
    }

    const localPreferredId =
      localStorage.getItem(`sg-${prefix}-selected-quiz-course-id`) ||
      (getActiveCourse()?.id ? String(getActiveCourse()?.id) : "") ||
      (enrolledCourses[0]?.id ? String(enrolledCourses[0].id) : "");

    const localMatched =
      enrolledCourses.find((c) => String(c.id) === localPreferredId) ||
      getActiveCourse() ||
      enrolledCourses[0] ||
      null;

    if (enrolledCourses.length > 0) {
      setCourses(enrolledCourses);
    }
    if (localMatched?.id) {
      setSelectedCourseId(String(localMatched.id));
      setCourseTopics(Array.isArray(localMatched.topics) ? localMatched.topics : []);
    }

    let seededKitId: string | null = null;
    if (localMatched?.id) {
      const cached = readCachedCourseQuiz(String(localMatched.id), localMatched.name);
      if (cached) {
        seededKitId = cached.kitId;
        setCourseQuizzes([cached]);
        setKitId(cached.kitId.startsWith("local-") ? null : cached.kitId);
        if (cached.language === "ar" || cached.language === "en") {
          setKitLang(cached.language);
        }
        setAllQuizQuestions(cached.questions);
        const inferred = inferQuizTypeFromQuestions(cached.questions);
        setSelectedQuizType(inferred);
        resetSessionState(cached.questions, false);
        setLoadingQuiz(false);
      }
    }

    const init = async () => {
      try {
        let list = enrolledCourses;
        try {
          const remote = await browseService.getEnrolledCourses();
          if (Array.isArray(remote) && remote.length > 0) {
            list = remote;
          }
        } catch {}
        setCourses(list);
        if (list.length > 0) {
          setHasCourses(true);
        }

        const preferredCourseId =
          localStorage.getItem(`sg-${prefix}-selected-quiz-course-id`) ||
          (getActiveCourse()?.id ? String(getActiveCourse()?.id) : "") ||
          (list[0]?.id ? String(list[0].id) : "");

        const matched = list.find((c) => String(c.id) === preferredCourseId) || list[0] || null;
        if (matched) {
          setSelectedCourseId(String(matched.id));
          await loadQuizForCourse(matched, String(matched.id) === String(localMatched?.id || "") ? seededKitId : null);
        } else if (enrolled) {
          await loadQuizForCourse(null, seededKitId);
        }
      } finally {
        setLoadingQuiz(false);
      }
    };

    init();
  }, [loadQuizForCourse, resetSessionState]);

  // Keep courses and quiz history in sync when new courses or quiz scores are added
  useEffect(() => {
    const syncCoursesAndScores = () => {
      const updatedCourses = getUserCourses();
      if (updatedCourses.length > 0) {
        setCourses(updatedCourses);
        setHasCourses(true);
        setSelectedCourseId((prev) => {
          if (prev && updatedCourses.some((c) => String(c.id) === prev)) return prev;
          return String(updatedCourses[0]!.id);
        });
      }
      setPastScores(getQuizScores());
      setLastSavedScore(getLastQuizScore());
    };

    window.addEventListener("sg-courses-updated", syncCoursesAndScores);
    window.addEventListener("sg-quiz-scores-updated", syncCoursesAndScores);
    window.addEventListener("storage", syncCoursesAndScores);
    return () => {
      window.removeEventListener("sg-courses-updated", syncCoursesAndScores);
      window.removeEventListener("sg-quiz-scores-updated", syncCoursesAndScores);
      window.removeEventListener("storage", syncCoursesAndScores);
    };
  }, []);

  const handleSelectQuizKit = (opt: CourseQuizOption) => {
    const serverId = opt.kitId && !opt.kitId.startsWith("local-") ? opt.kitId : null;
    setKitId(serverId);
    if (opt.language === "ar" || opt.language === "en") {
      setKitLang(opt.language);
    }
    const capped = opt.questions.slice(0, MAX_QUIZ_QUESTIONS);
    setAllQuizQuestions(capped);
    const inferred = inferQuizTypeFromQuestions(capped);
    setSelectedQuizType(inferred);
    resetSessionState(capped, false);
  };

  const handleFinish = async () => {
    if (quizPhase === "results" || isFinishingRef.current) return;
    isFinishingRef.current = true;

    let finalScore = Object.values(questionResults).filter((r) => r.correct).length;
    let total = questions.length;
    let pct = total > 0 ? Math.round((finalScore / total) * 100) : 0;
    let earnedXp = 0;

    if (kitId && !isRetryWrongMode) {
      try {
        const res = await studyService.submitQuiz(kitId, answers);
        finalScore = res.score;
        total = res.total || questions.length;
        pct = Math.round(res.percentage);
        earnedXp = res.xpEligible ? res.score * 50 : 0;

        if (Array.isArray(res.results)) {
          const merged: Record<string, QuizQuestionResult> = {};
          res.results.forEach((r) => {
            merged[r.questionId] = r;
          });
          setQuestionResults((prev) => ({ ...prev, ...merged }));
        }
        await refreshGamification();
      } catch (err: any) {
        toast.error(err?.message || "Failed to grade quiz on the server.");
        isFinishingRef.current = false;
        return;
      }
    }

    const timedBonus = quizMode === "timed" ? fastBonusXp : 0;
    const totalXp = earnedXp + timedBonus;
    if (timedBonus > 0) {
      addPoints(timedBonus);
    }

    const durations = questionDurationsRef.current;
    if (quizMode === "timed" && durations.length > 0) {
      const avg = durations.reduce((sum, d) => sum + d, 0) / durations.length;
      setAverageTimeSeconds(avg);
    } else {
      setAverageTimeSeconds(null);
    }

    setScore(finalScore);
    setXpAwardedThisSession(totalXp);
    setQuizPhase("results");
    play("victory");

    if (!isRetryWrongMode) {
      const selectedCourseObj = courses.find((c) => String(c.id) === selectedCourseId);
      const courseName = selectedCourseObj?.name || getActiveCourse()?.name || "Course Practice";

      const scoreRecord: SavedQuizScore = {
        id: `quiz-${Date.now()}`,
        date: new Date().toISOString(),
        courseName,
        score: finalScore,
        total,
        percentage: pct,
        xpAwarded: earnedXp,
      };

      saveQuizScore(scoreRecord);
      setLastSavedScore(scoreRecord);
      setPastScores(getQuizScores());
      if (earnedXp > 0) {
        toast.success(`Quiz passed! Server awarded +${earnedXp} XP (${finalScore}/${total}) ✨`);
      } else {
        toast.success(`Quiz submitted (${finalScore}/${total}) ✨`);
      }
    } else {
      toast.success(`Wrong-answer retry complete (${finalScore}/${total}) ✨`);
    }
  };

  const activeQuestion = questions[i];
  const activeQuestionType = activeQuestion
    ? (
        activeQuestion.type ||
        (activeQuestion.options &&
        activeQuestion.options.length === 2 &&
        activeQuestion.options.includes("True") &&
        activeQuestion.options.includes("False")
          ? "TRUE_FALSE"
          : activeQuestion.options && activeQuestion.options.length > 0
          ? "MCQ"
          : "SHORT_ANSWER")
      ).toUpperCase()
    : "MCQ";
  const isActiveShort = activeQuestionType === "SHORT_ANSWER";
  const activeResult = activeQuestion ? questionResults[activeQuestion.id] : undefined;
  const isActiveAnswered = activeQuestion
    ? isActiveShort
      ? shortSubmitted && Boolean(activeResult)
      : pick !== null && Boolean(activeResult)
    : false;

  const recordAnswerFeedback = useCallback(
    (correct: boolean) => {
      const elapsedSec = Math.max(0.5, (Date.now() - questionStartRef.current) / 1000);
      questionDurationsRef.current.push(elapsedSec);

      if (correct) {
        const nextStreak = currentStreak + 1;
        setCurrentStreak(nextStreak);
        setBestStreak((prev) => Math.max(prev, nextStreak));
        if (nextStreak >= 3) {
          play("streak");
        } else {
          play("correct");
        }
        const perQuestionBudgetSec = Math.max(
          10,
          (timedDuration * 60) / Math.max(1, questions.length)
        );
        if (quizMode === "timed" && elapsedSec <= perQuestionBudgetSec * 0.5) {
          setFastBonusXp((prev) => prev + 10);
        }
        setFeedbackBanner(
          CORRECT_MESSAGES[Math.floor(Math.random() * CORRECT_MESSAGES.length)]!
        );
      } else {
        setCurrentStreak(0);
        play("wrong");
        setFeedbackBanner(
          WRONG_MESSAGES[Math.floor(Math.random() * WRONG_MESSAGES.length)]!
        );
      }
    },
    [currentStreak, play, questions.length, quizMode, timedDuration]
  );

  const handleAdvanceQuestion = useCallback(() => {
    if (i >= questions.length - 1) {
      handleFinish();
    } else {
      setI((prev) => prev + 1);
      setPick(null);
      setShortInput("");
      setShortSubmitted(false);
      setFeedbackBanner("");
      questionStartRef.current = Date.now();
    }
  }, [i, questions.length]);

  const handlePickOption = useCallback(
    async (idx: number) => {
      if (!activeQuestion || isActiveAnswered || gradingQuestion) return;
      setPick(idx);
      const submission: AnswerSubmission = {
        questionId: activeQuestion.id,
        selectedOptionIndex: idx,
      };
      setAnswers((prev) => [
        ...prev.filter((a) => a.questionId !== activeQuestion.id),
        submission,
      ]);

      if (kitId) {
        setGradingQuestion(true);
        try {
          const res = await studyService.checkQuizAnswer(kitId, submission);
          setQuestionResults((prev) => ({ ...prev, [activeQuestion.id]: res }));
          if (res.correct) setScore((s) => s + 1);
          recordAnswerFeedback(Boolean(res.correct));
        } catch (err: any) {
          toast.error(err?.message || "Could not grade answer on server.");
          setPick(null);
        } finally {
          setGradingQuestion(false);
        }
      } else {
        setQuestionResults((prev) => ({
          ...prev,
          [activeQuestion.id]: {
            questionId: activeQuestion.id,
            correct: false,
            explanation: "Server kit unavailable for grading.",
          },
        }));
        recordAnswerFeedback(false);
      }
    },
    [activeQuestion, isActiveAnswered, gradingQuestion, kitId, recordAnswerFeedback]
  );

  const handleShortSubmit = useCallback(async () => {
    if (!activeQuestion || isActiveAnswered || gradingQuestion || !shortInput.trim()) return;
    const given = shortInput.trim();
    const submission: AnswerSubmission = {
      questionId: activeQuestion.id,
      answerText: given,
    };
    setAnswers((prev) => [
      ...prev.filter((a) => a.questionId !== activeQuestion.id),
      submission,
    ]);

    if (kitId) {
      setGradingQuestion(true);
      try {
        const res = await studyService.checkQuizAnswer(kitId, submission);
        setQuestionResults((prev) => ({ ...prev, [activeQuestion.id]: res }));
        setShortSubmitted(true);
        if (res.correct) setScore((s) => s + 1);
        recordAnswerFeedback(Boolean(res.correct));
      } catch (err: any) {
        toast.error(err?.message || "Could not grade answer on server.");
      } finally {
        setGradingQuestion(false);
      }
    } else {
      setQuestionResults((prev) => ({
        ...prev,
        [activeQuestion.id]: {
          questionId: activeQuestion.id,
          correct: false,
          explanation: "Server kit unavailable for grading.",
        },
      }));
      setShortSubmitted(true);
      recordAnswerFeedback(false);
    }
  }, [activeQuestion, isActiveAnswered, gradingQuestion, shortInput, kitId, recordAnswerFeedback]);

  const handleSelfAssessCorrect = useCallback(async () => {
    if (!activeQuestion || !kitId || !activeResult || activeResult.correct || gradingQuestion) return;
    const updatedSub: AnswerSubmission = {
      questionId: activeQuestion.id,
      answerText: shortInput.trim(),
      selfAssessedCorrect: true,
    };
    setAnswers((prev) => [
      ...prev.filter((a) => a.questionId !== activeQuestion.id),
      updatedSub,
    ]);
    setGradingQuestion(true);
    try {
      const res = await studyService.checkQuizAnswer(kitId, updatedSub);
      setQuestionResults((prev) => ({ ...prev, [activeQuestion.id]: res }));
      if (res.correct) {
        setScore((s) => s + 1);
        setCurrentStreak((prev) => {
          const next = prev + 1;
          setBestStreak((b) => Math.max(b, next));
          return next;
        });
        play("correct");
        toast.success("Marked correct via self-assessment.");
      }
    } catch (err: any) {
      toast.error(err?.message || "Could not update self-assessment.");
    } finally {
      setGradingQuestion(false);
    }
  }, [activeQuestion, kitId, activeResult, gradingQuestion, shortInput, play]);

  const handleFinishRef = useRef(handleFinish);
  handleFinishRef.current = handleFinish;

  // Whole-quiz Timed Challenge countdown
  useEffect(() => {
    if (quizPhase !== "playing" || quizMode !== "timed") {
      return;
    }

    const id = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          play("wrong");
          toast("Time's up! Finishing your quiz ⏱️");
          window.setTimeout(() => {
            handleFinishRef.current();
          }, 250);
          return 0;
        }
        const next = prev - 1;
        if (next <= 10 && next > 0) {
          play("warning");
        }
        return next;
      });
    }, 1000);

    return () => window.clearInterval(id);
  }, [quizPhase, quizMode, play]);

  // Keyboard shortcuts during quiz (1-4 / A-D to answer, Enter to continue)
  useEffect(() => {
    if (quizPhase !== "playing" || !activeQuestion) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (!isActiveAnswered && !isActiveShort && !gradingQuestion) {
        const keyMap: Record<string, number> = {
          "1": 0,
          "2": 1,
          "3": 2,
          "4": 3,
          a: 0,
          b: 1,
          c: 2,
          d: 3,
        };
        const idx = keyMap[e.key.toLowerCase()];
        const optionCount =
          activeQuestionType === "TRUE_FALSE"
            ? 2
            : activeQuestion.options?.length ?? 0;
        if (idx !== undefined && idx < optionCount) {
          e.preventDefault();
          handlePickOption(idx);
          return;
        }
      }

      if (e.key === "Enter" && isActiveAnswered && !gradingQuestion) {
        e.preventDefault();
        play("click");
        handleAdvanceQuestion();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    quizPhase,
    activeQuestion,
    activeQuestionType,
    isActiveAnswered,
    isActiveShort,
    gradingQuestion,
    handlePickOption,
    handleAdvanceQuestion,
    play,
  ]);

  const selectedCourseObj = courses.find((c) => String(c.id) === selectedCourseId) || getActiveCourse();
  const activeCourseName = selectedCourseObj?.name || "Practice Quiz";
  const courseTheme = useMemo(() => getCourseTheme(activeCourseName), [activeCourseName]);
  const CourseIcon = courseTheme.Icon;

  const courseHasContent = useMemo(
    () => isCourseMaterialUploaded(selectedCourseObj) || courseTopics.length > 0,
    [selectedCourseObj, courseTopics.length]
  );

  const activeChapterNames = useMemo(() => {
    const activeKit = courseQuizzes.find((oq) => oq.kitId === kitId) || courseQuizzes[0];
    if (activeKit?.chapters && activeKit.chapters.length > 0) return activeKit.chapters;
    if (courseTopics.length > 0) {
      return groupTopicsIntoChapters(courseTopics, activeCourseName).map(formatChapterLabel);
    }
    if (selectedCourseObj?.topics && selectedCourseObj.topics.length > 0) {
      return groupTopicsIntoChapters(selectedCourseObj.topics, activeCourseName).map(formatChapterLabel);
    }
    return activeKit?.label ? [activeKit.label] : ["Chapter review"];
  }, [courseQuizzes, kitId, courseTopics, activeCourseName, selectedCourseObj]);

  const filteredPastScores = useMemo(() => {
    if (!selectedCourseObj?.name) return [];
    const targetName = selectedCourseObj.name.trim().toLowerCase();
    return pastScores.filter(
      (ps) => (ps.courseName || "").trim().toLowerCase() === targetName
    );
  }, [pastScores, selectedCourseObj?.name]);

  const handleSelectCourse = useCallback(
    async (nextId: string) => {
      setSelectedCourseId(nextId);
      const prefix = getUserStoragePrefix();
      localStorage.setItem(`sg-${prefix}-selected-quiz-course-id`, nextId);
      const nextCourse = courses.find((c) => String(c.id) === nextId) || null;
      if (nextCourse) {
        saveActiveCourse(nextCourse);
      }
      setCourseTopics(Array.isArray(nextCourse?.topics) ? nextCourse.topics : []);
      const cached = readCachedCourseQuiz(nextId, nextCourse?.name);
      if (cached) {
        setCourseQuizzes([cached]);
        setKitId(cached.kitId.startsWith("local-") ? null : cached.kitId);
        if (cached.language === "ar" || cached.language === "en") {
          setKitLang(cached.language);
        }
        setAllQuizQuestions(cached.questions);
        const inferred = inferQuizTypeFromQuestions(cached.questions);
        setSelectedQuizType(inferred);
        resetSessionState(cached.questions, false);
        setLoadingQuiz(false);
        await loadQuizForCourse(nextCourse, cached.kitId);
      } else {
        setCourseQuizzes([]);
        setKitId(null);
        setAllQuizQuestions([]);
        setLoadingQuiz(true);
        resetSessionState([], false);
        try {
          await loadQuizForCourse(nextCourse);
        } finally {
          setLoadingQuiz(false);
        }
      }
    },
    [courses, loadQuizForCourse, resetSessionState]
  );

  const handleGenerateQuiz = useCallback(
    async ({
      selectedChapters,
      selectedTopics,
      questionCount,
      quizType,
      difficulty,
    }: GenerateQuizSubmitParams) => {
      if (!selectedCourseObj || isGeneratingQuiz) return;
      setIsGeneratingQuiz(true);
      try {
        const topicsToUse =
          selectedTopics.length > 0
            ? selectedTopics
            : courseTopics.length > 0
            ? courseTopics
            : Array.isArray(selectedCourseObj.topics)
            ? selectedCourseObj.topics
            : [];

        if (topicsToUse.length === 0) {
          toast.error("Please add chapters or syllabus material in My Courses first.");
          return;
        }

        const targetCourseId = String(selectedCourseObj.id);
        const requestedCount = clampQuizQuestionCount(questionCount);

        const hasArabic =
          /[\u0600-\u06FF]/.test(selectedCourseObj.name || "") ||
          topicsToUse.some((t) => /[\u0600-\u06FF]/.test(t.name || ""));
        const chapterLang = hasArabic ? "ar" : "en";

        const numericCourseId = Number(selectedCourseObj.id);
        const payload = {
          course_id: Number.isFinite(numericCourseId) && numericCourseId > 0 ? numericCourseId : undefined,
          course_name: selectedCourseObj.name,
          language: chapterLang,
          quiz_type: quizType,
          difficulty,
          total_questions: requestedCount,
          topics: topicsToUse.map((t, idx) => ({
            ref: String(t.id || idx + 1),
            chapter_title: t.name,
            subtopics:
              Array.isArray((t as any).subtopics) && (t as any).subtopics.length > 0
                ? (t as any).subtopics.map((s: any) => (typeof s === "object" && s?.title ? s.title : String(s)))
                : [t.name],
            source_excerpt: (t as any).contentExcerpt || undefined,
            is_heavily_tested: false,
            is_hard: false,
          })),
          flashcards_per_topic: 2,
          questions_per_topic: Math.min(30, Math.max(1, Math.ceil(requestedCount / topicsToUse.length))),
        };

        const res = await fetchApi<any>("/api/v1/study-kits/generate", {
          method: "POST",
          body: JSON.stringify(payload),
        });

        const generatedKitId: string | null = res?.data?.id || res?.data?.kitId || null;
        const rawQuestions: QuestionItem[] = [];
        if (Array.isArray(res?.data?.topics)) {
          res.data.topics.forEach((tk: any) => {
            (tk.quiz || []).forEach((q: any, qIdx: number) => {
              const qType = (q.type || "MCQ").toUpperCase();
              const options =
                qType === "TRUE_FALSE"
                  ? ["True", "False"]
                  : qType === "SHORT_ANSWER"
                  ? []
                  : q.options || [];
              rawQuestions.push({
                id: q.questionId || `q-${Date.now()}-${qIdx}`,
                type: qType,
                q: q.question || q.q,
                options,
                chapter: tk.chapterTitle || tk.ref || selectedCourseObj.name,
              });
            });
          });
        }

        const filteredQuestions =
          quizType === "MIXED"
            ? rawQuestions
            : rawQuestions.filter((q) => (q.type || "MCQ").toUpperCase() === quizType);
        const generatedQuestions = (filteredQuestions.length > 0 ? filteredQuestions : rawQuestions).slice(
          0,
          requestedCount
        );

        if (generatedQuestions.length === 0) {
          toast.error("Could not generate quiz questions from the course syllabus. Please try again.");
          return;
        }

        const prefix = getUserStoragePrefix();
        const chapterLabels =
          selectedChapters.length > 0
            ? selectedChapters.map(formatChapterLabel)
            : groupTopicsIntoChapters(topicsToUse, selectedCourseObj.name).map(formatChapterLabel);
        const chapterTitle = chapterLabels.join(", ");
        const option: CourseQuizOption = {
          kitId: generatedKitId || `local-${targetCourseId}`,
          label: chapterTitle || selectedCourseObj.name,
          chapters: chapterLabels,
          language: chapterLang,
          difficulty,
          questions: generatedQuestions,
        };

        localStorage.setItem(
          `sg-${prefix}-course-quiz-${targetCourseId}`,
          JSON.stringify({
            kitId: generatedKitId,
            courseId: selectedCourseObj.id,
            courseName: selectedCourseObj.name,
            chapterTitle,
            chapters: chapterLabels,
            language: chapterLang,
            difficulty,
            questions: generatedQuestions,
          })
        );
        if (generatedKitId) {
          localStorage.setItem(`sg-${prefix}-course-kit-${targetCourseId}`, generatedKitId);
        }

        setSelectedQuizType(quizType);
        setSelectedDifficulty(difficulty);
        setQuizMode(null);
        setCourseQuizzes([option]);
        setKitId(generatedKitId);
        setKitLang(chapterLang);
        setAllQuizQuestions(generatedQuestions);
        resetSessionState(generatedQuestions, false, "intro");
        setGenerateDialogOpen(false);
        window.scrollTo({ top: 0, behavior: "smooth" });
        toast.success(`Generated ${generatedQuestions.length} quiz questions! ✨`);
      } catch (err: any) {
        toast.error(err?.message || "Failed to generate quiz. Please try again.");
      } finally {
        setIsGeneratingQuiz(false);
      }
    },
    [selectedCourseObj, isGeneratingQuiz, courseTopics, resetSessionState]
  );

  // Auto-open Generate Quiz dialog when entering Quiz page without a generated quiz
  useEffect(() => {
    if (
      !loadingQuiz &&
      quizPhase === "intro" &&
      questions.length === 0 &&
      selectedCourseId &&
      courseHasContent &&
      hasCourses !== false &&
      autoOpenedForCourseRef.current !== selectedCourseId
    ) {
      autoOpenedForCourseRef.current = selectedCourseId;
      setGenerateDialogOpen(true);
    }
  }, [loadingQuiz, quizPhase, questions.length, selectedCourseId, courseHasContent, hasCourses]);

  const daysUntilExam = useMemo(() => {
    const rawDate = (selectedCourseObj as { examDate?: string } | null)?.examDate;
    if (!rawDate) return null;
    const diff = Math.ceil((new Date(rawDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    return Number.isFinite(diff) && diff >= 0 ? diff : null;
  }, [selectedCourseObj]);

  const quizTypeLabel = useMemo(
    () => formatQuizTypeLabel(selectedQuizType),
    [selectedQuizType]
  );

  const difficultyLabel = useMemo(
    () => formatQuizDifficultyLabel(selectedDifficulty),
    [selectedDifficulty]
  );

  const estimatedMinutes = useMemo(() => {
    if (quizMode === "timed") return timedDuration;
    if (questions.length === 0) return 5;
    return Math.max(1, Math.ceil((questions.length * 35) / 60));
  }, [questions.length, quizMode, timedDuration]);

  if (hasCourses === false) {
    return (
      <div className="mx-auto max-w-xl">
        <PageTitle title="Quiz" sub="Active Recall Practice" />
        <Card className="flex flex-col items-center justify-center py-16 text-center">
          <div className="mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-amber-500/10 text-amber-500 ring-4 ring-amber-500/20">
            <Lock className="h-8 w-8" />
          </div>
          <Genie pose="low" className="mb-4 h-24 w-24" />
          <h2 className="text-2xl font-semibold text-foreground">Course Required</h2>
          <p className="mt-2 max-w-md text-sm text-muted-foreground">
            You haven't chosen or added any courses yet. Quizzes are generated from your course topics and syllabi.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button variant="magic" size="lg" asChild>
              <Link to="/courses">
                <Plus className="mr-2 h-4 w-4" /> Add a Course First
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

  if (quizPhase === "intro" || loadingQuiz || !questions || questions.length === 0) {
    return (
      <>
        <QuizIntro
          userName={user?.fullName || "Scholar"}
          courseName={activeCourseName}
          chapterLabel={activeChapterNames[0] || "Chapter review"}
          chapterNames={activeChapterNames}
          courses={courses}
          selectedCourseId={selectedCourseId}
          onChangeCourse={handleSelectCourse}
          questionCount={questions.length}
          quizTypeLabel={quizTypeLabel}
          difficultyLabel={difficultyLabel}
          estimatedMinutes={estimatedMinutes}
          streak={streak}
          xp={points}
          daysLeft={daysUntilExam}
          mode={quizMode ?? "relax"}
          duration={timedDuration}
          muted={muted}
          isLoading={loadingQuiz}
          courseHasContent={courseHasContent}
          isGeneratingQuiz={isGeneratingQuiz}
          onGenerateQuiz={() => setGenerateDialogOpen(true)}
          onNewQuiz={() => setGenerateDialogOpen(true)}
          courseQuizzes={courseQuizzes.map((oq) => ({
            kitId: oq.kitId,
            label: oq.label,
            questionCount: oq.questions.length,
          }))}
          selectedKitId={kitId}
          onSelectQuizKit={(nextKitId) => {
            const chosen = courseQuizzes.find((oq) => oq.kitId === nextKitId);
            if (chosen) handleSelectQuizKit(chosen);
          }}
          pastScores={filteredPastScores}
          onSelectMode={handleSelectMode}
          onSelectDuration={handleSelectDuration}
          onToggleMute={toggleMute}
          onPlayClick={() => play("click")}
          onStart={() => {
            if (!quizMode) return;
            play("click");
            setTimeLeft(timedDuration * 60);
            questionStartRef.current = Date.now();
            setQuizPhase("countdown");
          }}
        />
        <GenerateQuizDialog
          open={generateDialogOpen}
          onOpenChange={setGenerateDialogOpen}
          course={selectedCourseObj}
          topics={courseTopics}
          isGenerating={isGeneratingQuiz}
          onGenerate={handleGenerateQuiz}
        />
      </>
    );
  }

  if (quizPhase === "countdown") {
    return (
      <QuizCountdown
        courseName={activeCourseName}
        muted={muted}
        onToggleMute={toggleMute}
        onPlaySound={play}
        onComplete={() => {
          setTimeLeft(timedDuration * 60);
          questionStartRef.current = Date.now();
          setQuizPhase("playing");
        }}
      />
    );
  }

  const q = questions[i]!;

  if (quizPhase === "results") {
    return (
      <QuizResults
        courseName={activeCourseName}
        score={score}
        total={questions.length}
        xpAwarded={xpAwardedThisSession}
        bestStreak={bestStreak}
        averageTimeSeconds={averageTimeSeconds}
        mode={quizMode ?? "relax"}
        isRetryWrongMode={isRetryWrongMode}
        questions={questions}
        questionResults={questionResults}
        answers={answers}
        pastScores={filteredPastScores}
        kitLang={kitLang}
        muted={muted}
        onToggleMute={toggleMute}
        onPlayClick={() => play("click")}
        onRetryWrong={(wrongQs) => {
          const mapped = questions.filter((item) =>
            wrongQs.some((w) => w.id === item.id)
          );
          resetSessionState(mapped, true, "playing");
        }}
        onTryAgain={() =>
          resetSessionState(
            allQuizQuestions.length > 0 ? allQuizQuestions : questions,
            false,
            "intro"
          )
        }
      />
    );
  }

  const currentType = activeQuestionType;
  const isShort = isActiveShort;
  const isTrueFalse = currentType === "TRUE_FALSE";
  const currentResult = activeResult;
  const answered = isActiveAnswered;
  const isCurrentCorrect = Boolean(currentResult?.correct);

  const isRtl = isRtlContent(q.q, kitLang);

  return (
    <div className="mx-auto max-w-2xl" dir={isRtl ? "rtl" : "ltr"}>
      <PageTitle
        title="Quiz"
        sub={
          isRetryWrongMode
            ? "Retrying missed questions"
            : lastSavedScore
            ? `Chapter review · Last score: ${lastSavedScore.score}/${lastSavedScore.total} (${lastSavedScore.percentage}%)`
            : "Chapter review"
        }
        right={
          <div className="flex items-center gap-2">
            {currentStreak >= 2 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-600 dark:text-amber-300">
                <Flame className="h-3.5 w-3.5" />
                <span>🔥 {currentStreak} in a row!</span>
              </span>
            )}
            <SoundToggle muted={muted} onToggle={toggleMute} />
          </div>
        }
      />
      <div className="mb-4 h-2.5 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full bg-gradient-to-r transition-all duration-300",
            courseTheme.gradientBg
          )}
          style={{ width: `${((i + (answered ? 1 : 0)) / questions.length) * 100}%` }}
        />
      </div>
      <AnimatePresence mode="wait">
        <motion.div
          key={q.id}
          initial={prefersReduced ? false : { opacity: 0, x: 18 }}
          animate={{ opacity: 1, x: 0 }}
          exit={prefersReduced ? { opacity: 0 } : { opacity: 0, x: -18 }}
          transition={{ duration: 0.22 }}
        >
          <Card
            className={cn(
              "transition-all duration-200",
              answered && isCurrentCorrect && "border-emerald-500/60 shadow-[0_0_24px_rgba(16,185,129,0.16)]",
              answered && !isCurrentCorrect && "border-rose-500/50"
            )}
          >
            {/* Slim Sticky Course Header */}
            <div className="sticky top-16 z-10 -mx-4 -mt-4 mb-4 flex items-center justify-between gap-2 rounded-t-2xl border-b border-border/60 bg-card/95 px-4 py-2.5 backdrop-blur-sm sm:-mx-6 sm:-mt-6 sm:px-6">
              <div className="flex min-w-0 items-center gap-2">
                <div
                  className={cn(
                    "grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br text-white shadow-2xs",
                    courseTheme.gradientBg
                  )}
                >
                  <CourseIcon className="h-3.5 w-3.5" aria-hidden="true" />
                </div>
                <span
                  className="truncate text-xs font-bold text-foreground sm:text-sm"
                  title={activeCourseName}
                >
                  <bdi>{activeCourseName}</bdi>
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <span className="hidden text-xs font-semibold text-muted-foreground sm:inline">
                  Question {i + 1} of {questions.length}
                </span>
                <span className="text-xs font-bold text-muted-foreground sm:hidden">
                  {i + 1} / {questions.length}
                </span>
                {quizMode === "timed" && (
                  <QuizTimer timeLeft={timeLeft} totalTime={timedDuration * 60} />
                )}
              </div>
            </div>
        <div className="mb-3 flex items-center justify-between">
          {isTrueFalse ? (
            <Badge variant="outline" className="border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400 font-semibold gap-1">
              ⚖️ True / False
            </Badge>
          ) : isShort ? (
            <Badge variant="outline" className="border-purple-500/30 bg-purple-500/10 text-purple-600 dark:text-purple-400 font-semibold gap-1">
              ✍️ Short Answer
            </Badge>
          ) : (
            <Badge variant="outline" className="border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold gap-1">
              🔘 Multiple Choice
            </Badge>
          )}
          <span className="text-xs text-muted-foreground">Question {i + 1} of {questions.length}</span>
        </div>

        <h2 className="text-xl sm:text-2xl font-semibold leading-relaxed">{q.q}</h2>

        {isTrueFalse && (
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              { label: "True", sub: "Statement is correct", val: 0 },
              { label: "False", sub: "Statement is incorrect", val: 1 },
            ].map((tf) => {
              const isSelected = pick === tf.val;
              const isTargetAnswer = answered && currentResult?.correctOptionIndex === tf.val;
              return (
                <button
                  key={tf.label}
                  disabled={answered || gradingQuestion}
                  onClick={() => handlePickOption(tf.val)}
                  className={cn(
                    "group relative flex items-center justify-between rounded-2xl border-2 p-5 text-left font-bold transition shadow-sm",
                    !answered && "hover:border-primary hover:bg-muted/40 bg-card/60",
                    answered && isTargetAnswer && "border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
                    answered && isSelected && !isTargetAnswer && "border-destructive bg-destructive/10 text-destructive"
                  )}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={cn(
                        "grid h-10 w-10 place-items-center rounded-xl border text-base font-bold",
                        answered && isTargetAnswer
                          ? "border-emerald-500 bg-emerald-500 text-white"
                          : "border-border bg-muted/60"
                      )}
                    >
                      {tf.label[0]}
                    </div>
                    <div>
                      <div className="text-lg">{tf.label}</div>
                      <div className="text-xs font-normal text-muted-foreground">{tf.sub}</div>
                    </div>
                  </div>
                  {answered && isTargetAnswer && <CheckCircle2 className="h-6 w-6 text-emerald-500" />}
                  {answered && isSelected && !isTargetAnswer && <XCircle className="h-6 w-6 text-destructive" />}
                </button>
              );
            })}
          </div>
        )}

        {isShort && (
          <div className="mt-6 space-y-3">
            <div className="relative">
              <Input
                disabled={answered || gradingQuestion}
                value={shortInput}
                onChange={(e) => setShortInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !answered && !gradingQuestion && shortInput.trim()) {
                    handleShortSubmit();
                  }
                }}
                placeholder={isRtl ? "اكتب إجابتك هنا (اضغط Enter للإرسال)..." : "Type your answer here (press Enter to submit)..."}
                className={cn(
                  "h-14 text-base px-4 rounded-xl transition font-medium",
                  isRtl ? "pl-32 text-right" : "pr-32",
                  answered && isCurrentCorrect && "border-emerald-500 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300",
                  answered && !isCurrentCorrect && "border-destructive bg-destructive/5 text-destructive"
                )}
              />
              {!answered && (
                <Button
                  size="sm"
                  variant="magic"
                  disabled={!shortInput.trim() || gradingQuestion}
                  onClick={handleShortSubmit}
                  className={cn("absolute top-2 h-10 px-4 font-bold", isRtl ? "left-2" : "right-2")}
                >
                  {gradingQuestion ? "Grading..." : "Submit Answer"}
                </Button>
              )}
            </div>
            {!answered && (
              <p className="text-[11px] text-muted-foreground">
                Tip: Press <kbd className="px-1.5 py-0.5 rounded border border-border bg-muted font-mono text-[10px]">Enter</kbd> to submit. Graded on the server with Unicode & Arabic normalization.
              </p>
            )}
          </div>
        )}

        {!isTrueFalse && !isShort && (
          <div className="mt-6 grid gap-3">
            {(q.options || []).map((o, idx) => {
              const letters = ["A", "B", "C", "D", "E"];
              const correct = answered && currentResult?.correctOptionIndex === idx;
              return (
                <button
                  key={`${q.id}-${idx}`}
                  disabled={answered || gradingQuestion}
                  onClick={() => handlePickOption(idx)}
                  className={cn(
                    "flex items-center justify-between rounded-xl border-2 px-4 py-3.5 text-left font-semibold transition shadow-sm",
                    !answered && "hover:border-primary hover:bg-muted/40",
                    answered && correct && "border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
                    answered && pick === idx && !correct && "border-destructive bg-destructive/10 text-destructive"
                  )}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={cn(
                        "grid h-7 w-7 place-items-center rounded-lg border text-xs font-bold shrink-0",
                        answered && correct
                          ? "border-emerald-500 bg-emerald-500 text-white"
                          : "border-border bg-muted/60"
                      )}
                    >
                      {letters[idx] || idx + 1}
                    </span>
                    <span>{o}</span>
                  </div>
                  {answered && correct && <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0" />}
                  {answered && pick === idx && !correct && <XCircle className="h-5 w-5 text-destructive shrink-0" />}
                </button>
              );
            })}
          </div>
        )}

        {answered && currentResult && (
          <div
            className={cn(
              "mt-5 rounded-xl border p-4 text-sm transition",
              isCurrentCorrect
                ? "border-emerald-500/30 bg-emerald-500/5 text-foreground"
                : "border-destructive/30 bg-destructive/5 text-foreground"
            )}
          >
            <div className="flex items-center justify-between gap-2 font-bold mb-1.5">
              {isCurrentCorrect ? (
                <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" /> Correct! {feedbackBanner && <span className="font-semibold">{feedbackBanner}</span>}
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-rose-600 dark:text-rose-400">
                  <XCircle className="h-4 w-4" /> Not quite. {feedbackBanner && <span className="font-semibold">{feedbackBanner}</span>}
                </span>
              )}

              {isShort && !isCurrentCorrect && kitId && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={gradingQuestion}
                  onClick={handleSelfAssessCorrect}
                  className="h-7 text-xs font-semibold border-emerald-500/40 text-emerald-600 hover:bg-emerald-500/10"
                >
                  My answer was right (Self-Assess)
                </Button>
              )}
            </div>

            {isShort && !isCurrentCorrect && currentResult.correctAnswerText && (
              <div className="mb-2 text-xs">
                <span className="font-semibold text-muted-foreground">Expected answer: </span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {currentResult.correctAnswerText}
                </span>
              </div>
            )}

            <div className="text-xs text-muted-foreground leading-relaxed">{currentResult.explanation}</div>
          </div>
        )}

        <div className="mt-6 flex justify-end">
          <Button
            variant="magic"
            disabled={!answered || gradingQuestion}
            onClick={() => {
              play("click");
              handleAdvanceQuestion();
            }}
          >
            {i === questions.length - 1 ? "See results" : "Next"}
          </Button>
        </div>
      </Card>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
