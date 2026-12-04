import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Flame,
  Loader2,
  Lock,
  Plus,
  Upload,
  XCircle,
} from "lucide-react";
import { Card, PageTitle } from "@/components/AppShell";
import { Genie } from "@/components/Genie";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { pageHead } from "@/lib/head";
import { browseService, studyService } from "@/lib/api/services";
import type { ClientQuizQuestion, Course, QuizQuestionResult } from "@/lib/api/types";
import { useApp } from "@/lib/app-state";
import {
  hasUserEnrolledCourses,
  hasUserUploadedMaterial,
  getUserCourses,
  getUserStoragePrefix,
  getActiveCourse,
  saveQuizScore,
  getQuizScores,
  getLastQuizScore,
  type SavedQuizScore,
} from "@/lib/courses-util";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { QuizIntro } from "./-quiz/QuizIntro";
import { QuizCountdown } from "./-quiz/QuizCountdown";
import { QuizTimer } from "./-quiz/QuizTimer";
import { QuizResults } from "./-quiz/QuizResults";
import type { QuizMode, TimedDuration } from "./-quiz/ModeSelector";
import { getCourseTheme } from "./-quiz/courseTheme";
import { SoundToggle } from "./-quiz/SoundToggle";
import { useSound } from "./-quiz/useSound";

type QuizPhase = "intro" | "countdown" | "playing" | "results";

const MODE_STORAGE_KEY = "sg-quiz-mode";
const DURATION_STORAGE_KEY = "sg-quiz-duration";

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
    const raw = Number(localStorage.getItem(DURATION_STORAGE_KEY));
    if (raw === 15 || raw === 30 || raw === 60) return raw;
  } catch {
    // ignore
  }
  return 30;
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
  language?: string | undefined;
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
      language: parsed.language,
      questions: parsed.questions,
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
  const [quizMode, setQuizMode] = useState<QuizMode>(readSavedMode);
  const [timedDuration, setTimedDuration] = useState<TimedDuration>(readSavedDuration);
  const [timeLeft, setTimeLeft] = useState<number>(readSavedDuration);
  const [currentStreak, setCurrentStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [fastBonusXp, setFastBonusXp] = useState(0);
  const [averageTimeSeconds, setAverageTimeSeconds] = useState<number | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState("");
  const questionStartRef = useRef<number>(Date.now());
  const questionDurationsRef = useRef<number[]>([]);

  const [hasCourses, setHasCourses] = useState<boolean | null>(null);
  const [hasMaterial, setHasMaterial] = useState<boolean | null>(null);
  const [loadingQuiz, setLoadingQuiz] = useState<boolean>(true);
  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>("");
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

  const handleSelectMode = useCallback((nextMode: QuizMode) => {
    setQuizMode(nextMode);
    try {
      localStorage.setItem(MODE_STORAGE_KEY, nextMode);
    } catch {
      // ignore
    }
  }, []);

  const handleSelectDuration = useCallback((nextDuration: TimedDuration) => {
    setTimedDuration(nextDuration);
    setTimeLeft(nextDuration);
    try {
      localStorage.setItem(DURATION_STORAGE_KEY, String(nextDuration));
    } catch {
      // ignore
    }
  }, []);

  const resetSessionState = useCallback(
    (
      loadedQuestions: QuestionItem[],
      retryWrong: boolean,
      nextPhase: QuizPhase = "intro"
    ) => {
      setQuestions(loadedQuestions);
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
      setTimeLeft(timedDuration);
      questionDurationsRef.current = [];
      questionStartRef.current = Date.now();
      setQuizPhase(nextPhase);
      isFinishingRef.current = false;
    },
    [timedDuration]
  );

  const loadQuizForCourse = useCallback(
    async (courseObj: Course | null, seededKitId?: string | null) => {
      const prefix = getUserStoragePrefix();
      const targetCourseId = courseObj?.id ? String(courseObj.id) : "";
      const options: CourseQuizOption[] = [];

      const isRealCourseId =
        targetCourseId &&
        !targetCourseId.startsWith("c-") &&
        !targetCourseId.startsWith("course-");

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
                options.push({
                  kitId: sk.kitId,
                  label: titles.length > 0 ? titles.join(", ") : `${courseObj?.name || "Course"} Quiz #${idx + 1}`,
                  language: sk.language,
                  questions: qs,
                });
              }
            });
          }
        } catch {}
      }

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
                  questions: qs.map(mapClientQuestion),
                });
              }
            } else if (Array.isArray(parsed?.questions) && parsed.questions.length > 0) {
              options.push({
                kitId: parsed.kitId || `local-${targetCourseId}`,
                label: parsed.chapterTitle || courseObj?.name || "Course Quiz",
                language: parsed.language,
                questions: parsed.questions,
              });
            }
          }
        } catch {}
      }

      // Backward-compatible single kit fallback when no per-course kits are stored
      if (options.length === 0) {
        const savedKit =
          (targetCourseId ? localStorage.getItem(`sg-${prefix}-course-kit-${targetCourseId}`) : null) ||
          localStorage.getItem(`sg-${prefix}-active-kit`) ||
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
                questions: qs.map(mapClientQuestion),
              });
            }
          } catch {}
        }
      }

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
    const uploaded = hasUserUploadedMaterial();
    setHasCourses(enrolled);
    setHasMaterial(uploaded);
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

    let seededKitId: string | null = null;
    if (localMatched?.id) {
      const cached = readCachedCourseQuiz(String(localMatched.id), localMatched.name);
      if (cached) {
        seededKitId = cached.kitId;
        setCourses(enrolledCourses);
        setSelectedCourseId(String(localMatched.id));
        setCourseQuizzes([cached]);
        setKitId(cached.kitId.startsWith("local-") ? null : cached.kitId);
        if (cached.language === "ar" || cached.language === "en") {
          setKitLang(cached.language);
        }
        setAllQuizQuestions(cached.questions);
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

  const handleSelectQuizKit = (opt: CourseQuizOption) => {
    const serverId = opt.kitId && !opt.kitId.startsWith("local-") ? opt.kitId : null;
    setKitId(serverId);
    if (opt.language === "ar" || opt.language === "en") {
      setKitLang(opt.language);
    }
    setAllQuizQuestions(opt.questions);
    resetSessionState(opt.questions, false);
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
        if (quizMode === "timed" && elapsedSec <= timedDuration * 0.5) {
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
    [currentStreak, play, quizMode, timedDuration]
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
      setTimeLeft(timedDuration);
      questionStartRef.current = Date.now();
    }
  }, [i, questions.length, timedDuration]);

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

  // Timed Challenge countdown
  useEffect(() => {
    if (
      quizPhase !== "playing" ||
      quizMode !== "timed" ||
      !activeQuestion ||
      isActiveAnswered ||
      gradingQuestion
    ) {
      return;
    }

    const id = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          questionDurationsRef.current.push(timedDuration);
          setCurrentStreak(0);
          play("wrong");
          setQuestionResults((r) => ({
            ...r,
            [activeQuestion.id]: {
              questionId: activeQuestion.id,
              correct: false,
              explanation: "Time ran out — take a breath and keep going!",
            },
          }));
          toast("Time's up! Moving to the next question 💪");
          window.setTimeout(() => {
            handleAdvanceQuestion();
          }, 450);
          return 0;
        }
        const next = prev - 1;
        if (next <= 5 && next > 0) {
          play("warning");
        }
        return next;
      });
    }, 1000);

    return () => window.clearInterval(id);
  }, [
    quizPhase,
    quizMode,
    activeQuestion,
    isActiveAnswered,
    gradingQuestion,
    timedDuration,
    play,
    handleAdvanceQuestion,
  ]);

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

  const handleSelectCourse = useCallback(
    async (nextId: string) => {
      setSelectedCourseId(nextId);
      const prefix = getUserStoragePrefix();
      localStorage.setItem(`sg-${prefix}-selected-quiz-course-id`, nextId);
      const nextCourse = courses.find((c) => String(c.id) === nextId) || null;
      const cached = readCachedCourseQuiz(nextId, nextCourse?.name);
      if (cached) {
        setCourseQuizzes([cached]);
        setKitId(cached.kitId.startsWith("local-") ? null : cached.kitId);
        if (cached.language === "ar" || cached.language === "en") {
          setKitLang(cached.language);
        }
        setAllQuizQuestions(cached.questions);
        resetSessionState(cached.questions, false);
        setLoadingQuiz(false);
        await loadQuizForCourse(nextCourse, cached.kitId);
      } else {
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

  const daysUntilExam = useMemo(() => {
    const rawDate = (selectedCourseObj as { examDate?: string } | null)?.examDate;
    if (!rawDate) return null;
    const diff = Math.ceil((new Date(rawDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    return Number.isFinite(diff) && diff >= 0 ? diff : null;
  }, [selectedCourseObj]);

  const quizTypeLabel = useMemo(() => {
    const types = new Set(questions.map((item) => (item.type || "MCQ").toUpperCase()));
    if (types.size > 1) return "Mixed";
    if (types.has("TRUE_FALSE")) return "True / False";
    if (types.has("SHORT_ANSWER")) return "Short Answer";
    return "Multiple Choice";
  }, [questions]);

  const estimatedMinutes = useMemo(() => {
    const secs = quizMode === "timed" ? questions.length * timedDuration : questions.length * 35;
    return Math.max(1, Math.ceil(secs / 60));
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

  if (hasMaterial === false) {
    return (
      <div className="mx-auto max-w-xl">
        <PageTitle title="Quiz" sub="Active Recall Practice" />
        <Card className="flex flex-col items-center justify-center py-16 px-6 text-center border-amber-500/40 bg-gradient-to-b from-amber-500/5 to-transparent shadow-soft">
          <div className="mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 ring-4 ring-amber-500/10">
            <AlertTriangle className="h-8 w-8" />
          </div>
          <h2 className="text-xl font-bold text-foreground">Course Syllabus Required</h2>
          <p className="mt-2 max-w-md text-xs text-muted-foreground leading-relaxed">
            Practice quizzes cannot be generated without syllabus material. Please upload your course syllabus or slide decks to automatically extract chapters and unlock practice quizzes.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button variant="magic" size="default" asChild className="gap-2 font-bold shadow-soft">
              <Link to="/courses">
                <Upload className="h-4 w-4" /> Upload Course Material
              </Link>
            </Button>
            <Button variant="outline" size="default" asChild>
              <Link to="/dashboard">Back to Dashboard</Link>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const courseSwitcher = courses.length > 0 && (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-card/70 p-2.5">
      <div className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground px-1">
        <BookOpen className="h-3.5 w-3.5 text-primary" />
        <span>Course:</span>
      </div>
      <select
        aria-label="Select quiz course"
        value={selectedCourseId}
        onChange={(e) => handleSelectCourse(e.target.value)}
        className="rounded-lg border border-border/70 bg-background px-2.5 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary/40"
      >
        {courses.map((c) => (
          <option key={c.id} value={String(c.id)}>
            {c.name}
          </option>
        ))}
      </select>

      {courseQuizzes.length > 1 && (
        <select
          aria-label="Select chapter quiz"
          value={kitId || ""}
          onChange={(e) => {
            const chosen = courseQuizzes.find((oq) => oq.kitId === e.target.value);
            if (chosen) handleSelectQuizKit(chosen);
          }}
          className="rounded-lg border border-border/70 bg-background px-2.5 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary/40"
        >
          {courseQuizzes.map((oq) => (
            <option key={oq.kitId} value={oq.kitId}>
              {oq.label} ({oq.questions.length} Qs)
            </option>
          ))}
        </select>
      )}
    </div>
  );

  if (loadingQuiz && (!questions || questions.length === 0)) {
    return (
      <div className="mx-auto max-w-xl" data-testid="quiz-loading-screen">
        <PageTitle title="Quiz" sub="Active Recall Practice" />
        {courseSwitcher}
        <Card className="flex flex-col items-center justify-center py-16 text-center">
          <Loader2 className="mb-4 h-8 w-8 animate-spin text-primary" />
          <h2 className="text-lg font-semibold text-foreground">Loading Quiz...</h2>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            Preparing your latest course questions.
          </p>
        </Card>
      </div>
    );
  }

  if (!questions || questions.length === 0) {
    return (
      <div className="mx-auto max-w-xl">
        <PageTitle title="Quiz" sub="Active Recall Practice" />
        {courseSwitcher}
        <Card className="flex flex-col items-center py-10 text-center">
          <Genie pose="mid" className="mb-4 h-24 w-24" />
          <h2 className="text-xl font-semibold text-foreground">
            {pastScores.length > 0 ? "Saved Quiz History" : "No active quizzes for this course"}
          </h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            {pastScores.length > 0
              ? `You have completed and saved ${pastScores.length} quizzes. Select a course or generate a new chapter quiz!`
              : "Once you generate a quiz from a course's chapters, it will appear here scoped to that course."}
          </p>

          {pastScores.length > 0 && (
            <div className="mt-6 w-full rounded-xl border border-border bg-card/60 p-4 text-left">
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3">
                <span>Completed Quiz Scores</span>
                <span>{pastScores.length} Saved</span>
              </div>
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {pastScores.map((ps, idx) => (
                  <div
                    key={ps.id || idx}
                    className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-foreground">{ps.courseName || "Practice Quiz"}</span>
                      <span className="ml-2 text-[10px] text-muted-foreground">
                        {new Date(ps.date).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-primary">
                        {ps.score}/{ps.total} ({ps.percentage}%)
                      </span>
                      <span className="rounded bg-gold/15 px-1.5 py-0.5 text-[10px] font-bold text-gold">
                        +{ps.xpAwarded} XP
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <Button variant="magic" className="mt-6" asChild>
            <Link to="/courses">
              <Plus className="mr-2 h-4 w-4" /> Practice from Courses
            </Link>
          </Button>
        </Card>
      </div>
    );
  }

  if (quizPhase === "intro") {
    return (
      <QuizIntro
        userName={user?.fullName || "Scholar"}
        courseName={activeCourseName}
        courses={courses}
        selectedCourseId={selectedCourseId}
        onChangeCourse={handleSelectCourse}
        questionCount={questions.length}
        quizTypeLabel={quizTypeLabel}
        estimatedMinutes={estimatedMinutes}
        streak={streak}
        xp={points}
        daysLeft={daysUntilExam}
        mode={quizMode}
        duration={timedDuration}
        muted={muted}
        onSelectMode={handleSelectMode}
        onSelectDuration={handleSelectDuration}
        onToggleMute={toggleMute}
        onPlayClick={() => play("click")}
        onStart={() => {
          play("click");
          setTimeLeft(timedDuration);
          questionStartRef.current = Date.now();
          setQuizPhase("countdown");
        }}
      />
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
          setTimeLeft(timedDuration);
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
        mode={quizMode}
        isRetryWrongMode={isRetryWrongMode}
        questions={questions}
        questionResults={questionResults}
        answers={answers}
        pastScores={pastScores}
        kitLang={kitLang}
        muted={muted}
        onToggleMute={toggleMute}
        courseSwitcher={courseSwitcher}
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
                  <QuizTimer timeLeft={timeLeft} totalTime={timedDuration} />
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
