import type { Course, CourseStatus, Topic } from "./api/types";

export function getUserStoragePrefix(): string {
  try {
    const userRaw = localStorage.getItem("sg-user");
    if (userRaw) {
      const u = JSON.parse(userRaw);
      if (u?.id) return `u${u.id}`;
      if (u?.email) return `u_${u.email.replace(/[^a-zA-Z0-9]/g, "_")}`;
    }
  } catch {}
  return "guest";
}

/**
 * Deduplicates chapter topics within a course syllabus.
 * Collapses duplicate chapter titles and removes synthetic "(Part X)" duplicates.
 */
export function deduplicateTopics(topics: Topic[]): Topic[] {
  if (!topics || !Array.isArray(topics)) return [];
  const seen = new Set<string>();
  const clean: Topic[] = [];

  for (const t of topics) {
    if (!t || !t.name) continue;
    const cleanName = t.name.replace(/\s*\(Part\s*\d+\)$/i, "").trim();
    const fileQualifier = t.fileIndex ? `f${t.fileIndex}` : (t.fileName ? t.fileName.toLowerCase() : "f1");
    const normKey = `${fileQualifier}::${cleanName
      .replace(/^chapter\s*\d+[:\s.-]*/i, "")
      .trim()
      .toLowerCase()}`;

    if (!normKey || seen.has(normKey)) continue;
    seen.add(normKey);

    clean.push({
      ...t,
      name: cleanName,
    });
  }

  return clean;
}

/**
 * Ensures that:
 * 1. The same syllabus / chapters are NEVER duplicated within a course.
 * 2. Courses with identical names are collapsed into a single canonical course.
 * 3. Different courses never mistakenly share identical chapter signatures.
 */
export function sanitizeUserCourses(courses: Course[]): Course[] {
  if (!courses || !Array.isArray(courses)) return [];

  // 1. Deduplicate courses by name (collapsing identical course entries)
  const seenCourseNames = new Map<string, Course>();
  for (const c of courses) {
    if (!c || !c.name) continue;
    const nameKey = c.name.trim().toLowerCase();
    const rawCode = c.code ? String(c.code).trim() : "";
    const cleanCode = rawCode.toUpperCase() === "CUSTOM" ? "" : rawCode;
    const cleanTopics = deduplicateTopics(c.topics || []);

    const candidate: Course = {
      ...c,
      code: cleanCode,
      topics: cleanTopics,
    };

    if (!seenCourseNames.has(nameKey)) {
      seenCourseNames.set(nameKey, candidate);
    } else {
      const existing = seenCourseNames.get(nameKey)!;
      const existingCount = existing.topics?.length || 0;
      const candidateCount = candidate.topics?.length || 0;
      const preferredTopics = candidateCount >= existingCount && candidateCount > 0
        ? candidate.topics
        : (existing.topics || candidate.topics || []);
      const mergedCandidate: Course = {
        ...existing,
        ...candidate,
        topics: preferredTopics,
        status: candidate.status === "ready" || existing.status === "ready" ? "ready" : candidate.status,
      };
      seenCourseNames.set(nameKey, mergedCandidate);
    }
  }

  const uniqueCourses = Array.from(seenCourseNames.values());
  const seenSignatures = new Map<string, string>(); // signature -> first course name

  // 2. Ensure distinct chapter signatures across different courses
  return uniqueCourses.map((item) => {
    if (!item.topics || item.topics.length === 0) return item;

    // Build a signature of chapter names
    const sig = item.topics
      .map((t) => t.name.trim().toLowerCase())
      .filter(Boolean)
      .join("|||");

    if (!sig) return item;

    if (seenSignatures.has(sig)) {
      const originalCourse = seenSignatures.get(sig);
      console.warn(`Sanitizing course "${item.name}": topics were duplicated from "${originalCourse}"`);
      return {
        ...item,
        status: "none" as CourseStatus,
        topics: [],
      };
    }

    seenSignatures.set(sig, item.name);
    return item;
  });
}

export function getUserCourses(): Course[] {
  try {
    const prefix = getUserStoragePrefix();
    if (prefix === "guest") {
      const raw = localStorage.getItem("sg-guest-courses") || localStorage.getItem("sg-user-courses");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return sanitizeUserCourses(parsed);
        }
      }
      return [];
    }

    // Strict account isolation: only read user-scoped key
    const raw = localStorage.getItem(`sg-${prefix}-courses`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return sanitizeUserCourses(parsed);
      }
    }
    return [];
  } catch {
    return [];
  }
}

export function saveUserCourses(courses: Course[]): void {
  const prefix = getUserStoragePrefix();
  const sanitized = sanitizeUserCourses(courses);

  const persist = (payload: Course[]) => {
    localStorage.setItem(`sg-${prefix}-courses`, JSON.stringify(payload));
    if (prefix === "guest") {
      localStorage.setItem("sg-user-courses", JSON.stringify(payload));
    }
  };

  try {
    persist(sanitized);
  } catch {
    // Retry with compacted contentExcerpt if localStorage quota is exceeded across multiple chapters
    try {
      const compacted = sanitized.map((c) => ({
        ...c,
        topics: (c.topics || []).map((t) =>
          t.contentExcerpt && t.contentExcerpt.length > 2500
            ? { ...t, contentExcerpt: t.contentExcerpt.slice(0, 2500) }
            : t
        ),
      }));
      persist(compacted);
    } catch {}
  }

  try {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("sg-courses-updated"));
    }
  } catch {}
}

export function getActiveCourse(): Course | null {
  try {
    const prefix = getUserStoragePrefix();
    const raw = localStorage.getItem(`sg-${prefix}-active-course`);
    if (raw) return JSON.parse(raw);
    if (prefix === "guest") {
      const legacy = localStorage.getItem("sg-active-course");
      if (legacy) return JSON.parse(legacy);
    }
    return null;
  } catch {
    return null;
  }
}

export function saveActiveCourse(course: Course | null): void {
  try {
    const prefix = getUserStoragePrefix();
    if (course) {
      localStorage.setItem(`sg-${prefix}-active-course`, JSON.stringify(course));
      if (prefix === "guest") {
        localStorage.setItem("sg-active-course", JSON.stringify(course));
      }
    } else {
      localStorage.removeItem(`sg-${prefix}-active-course`);
      if (prefix === "guest") {
        localStorage.removeItem("sg-active-course");
      }
    }
  } catch {}
}

export function getActivePlan(): any | null {
  try {
    const prefix = getUserStoragePrefix();
    const raw = localStorage.getItem(`sg-${prefix}-active-plan`);
    if (raw) return JSON.parse(raw);
    if (prefix === "guest") {
      const legacy = localStorage.getItem("sg-active-plan");
      if (legacy) return JSON.parse(legacy);
    }
    return null;
  } catch {
    return null;
  }
}

export function saveActivePlan(plan: any | null): void {
  try {
    const prefix = getUserStoragePrefix();
    if (plan) {
      localStorage.setItem(`sg-${prefix}-active-plan`, JSON.stringify(plan));
      if (prefix === "guest") {
        localStorage.setItem("sg-active-plan", JSON.stringify(plan));
      }
    } else {
      localStorage.removeItem(`sg-${prefix}-active-plan`);
      if (prefix === "guest") {
        localStorage.removeItem("sg-active-plan");
      }
    }
  } catch {}
}

export interface UserAcademicProfile {
  uni?: { id?: number | string; name: string } | null;
  col?: { id?: number | string; name: string } | null;
  major?: { id?: number | string; name: string } | null;
}

export function getUserAcademicProfile(): UserAcademicProfile {
  try {
    const prefix = getUserStoragePrefix();
    const uniRaw =
      localStorage.getItem(`sg-${prefix}-user-uni`) ||
      (prefix === "guest" ? localStorage.getItem("sg-user-uni") : null);
    const colRaw =
      localStorage.getItem(`sg-${prefix}-user-col`) ||
      (prefix === "guest" ? localStorage.getItem("sg-user-col") : null);
    const majorRaw =
      localStorage.getItem(`sg-${prefix}-user-major`) ||
      (prefix === "guest" ? localStorage.getItem("sg-user-major") : null);

    return {
      uni: uniRaw ? JSON.parse(uniRaw) : null,
      col: colRaw ? JSON.parse(colRaw) : null,
      major: majorRaw ? JSON.parse(majorRaw) : null,
    };
  } catch {
    return {};
  }
}

export function saveUserAcademicProfile(profile: UserAcademicProfile): void {
  try {
    const prefix = getUserStoragePrefix();
    if (profile.uni !== undefined) {
      if (profile.uni) {
        localStorage.setItem(`sg-${prefix}-user-uni`, JSON.stringify(profile.uni));
        if (prefix === "guest") localStorage.setItem("sg-user-uni", JSON.stringify(profile.uni));
      } else {
        localStorage.removeItem(`sg-${prefix}-user-uni`);
        if (prefix === "guest") localStorage.removeItem("sg-user-uni");
      }
    }
    if (profile.col !== undefined) {
      if (profile.col) {
        localStorage.setItem(`sg-${prefix}-user-col`, JSON.stringify(profile.col));
        if (prefix === "guest") localStorage.setItem("sg-user-col", JSON.stringify(profile.col));
      } else {
        localStorage.removeItem(`sg-${prefix}-user-col`);
        if (prefix === "guest") localStorage.removeItem("sg-user-col");
      }
    }
    if (profile.major !== undefined) {
      if (profile.major) {
        localStorage.setItem(`sg-${prefix}-user-major`, JSON.stringify(profile.major));
        if (prefix === "guest") localStorage.setItem("sg-user-major", JSON.stringify(profile.major));
      } else {
        localStorage.removeItem(`sg-${prefix}-user-major`);
        if (prefix === "guest") localStorage.removeItem("sg-user-major");
      }
    }
  } catch {}
}

export function getUserTaskKits(): Record<string, any> {
  try {
    const prefix = getUserStoragePrefix();
    const raw = localStorage.getItem(`sg-${prefix}-task-kits`);
    if (raw) return JSON.parse(raw);
    return {};
  } catch {
    return {};
  }
}

export function saveUserTaskKits(kits: Record<string, any>): void {
  try {
    const prefix = getUserStoragePrefix();
    localStorage.setItem(`sg-${prefix}-task-kits`, JSON.stringify(kits));
  } catch {}
}

export function isCourseMaterialUploaded(course: Course | null | undefined): boolean {
  if (!course) return false;
  return Boolean(
    course.status === "ready" ||
    (course.topics && course.topics.length > 0)
  );
}

export function hasUserUploadedMaterial(): boolean {
  const courses = getUserCourses();
  return courses.some((c) => isCourseMaterialUploaded(c));
}

export function hasUserEnrolledCourses(): boolean {
  return getUserCourses().length > 0;
}
export function toLocalDateStr(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export interface SavedQuizReviewItem {
  questionId: string;
  question: string;
  userAnswer: string;
  correctAnswer: string;
  correct: boolean;
  explanation?: string;
}

export interface SavedQuizScore {
  id: string;
  date: string;
  title?: string;
  quizId?: string;
  courseId?: string;
  courseName?: string;
  kitId?: string | null;
  chapters?: string[];
  quizType?: string;
  difficulty?: string;
  score: number;
  total: number;
  percentage: number;
  xpAwarded: number;
  questions?: Array<{
    id: string;
    type?: string;
    q: string;
    options?: string[];
    chapter?: string;
  }>;
  reviewItems?: SavedQuizReviewItem[];
}

export function saveQuizScore(record: SavedQuizScore): void {
  try {
    const prefix = getUserStoragePrefix();
    // 1. Save last quiz result
    localStorage.setItem(`sg-${prefix}-quiz-last-result`, JSON.stringify(record));
    localStorage.setItem("sg-quiz-last-result", JSON.stringify(record));

    // 2. Append to all quiz scores history
    const historyRaw =
      localStorage.getItem(`sg-${prefix}-quiz-scores`) ||
      localStorage.getItem("sg-quiz-scores") ||
      "[]";
    const history: SavedQuizScore[] = JSON.parse(historyRaw);
    history.unshift(record);
    const trimmed = history.slice(0, 50);
    localStorage.setItem(`sg-${prefix}-quiz-scores`, JSON.stringify(trimmed));
    localStorage.setItem("sg-quiz-scores", JSON.stringify(trimmed));

    // 3. Save per-course quiz score if courseName exists
    if (record.courseName) {
      const courseKey = `sg-${prefix}-quiz-course-${record.courseName.toLowerCase().trim()}`;
      localStorage.setItem(courseKey, JSON.stringify(record));
    }

    window.dispatchEvent(new Event("sg-quiz-scores-updated"));
    window.dispatchEvent(new Event("storage"));
  } catch {}
}

export interface SavedQuizQuestionItem {
  id: string;
  type?: string;
  q: string;
  options?: string[];
  correctOptionIndex?: number;
  correctAnswerText?: string | null;
  explanation?: string;
  chapter?: string;
}

export interface SavedQuizRecord {
  id: string;
  kitId?: string | null;
  courseId?: string;
  courseName?: string;
  title?: string;
  chapters?: string[];
  quizType?: string;
  difficulty?: string;
  createdAt: string;
  language?: string;
  questions: SavedQuizQuestionItem[];
}

export function saveGeneratedQuiz(record: SavedQuizRecord): void {
  try {
    const prefix = getUserStoragePrefix();
    const key = `sg-${prefix}-generated-quizzes`;
    const raw = localStorage.getItem(key) || "[]";
    const list: SavedQuizRecord[] = Array.isArray(JSON.parse(raw)) ? JSON.parse(raw) : [];
    const filtered = list.filter((item) => item.id !== record.id && (!record.kitId || item.kitId !== record.kitId));
    filtered.unshift(record);
    localStorage.setItem(key, JSON.stringify(filtered.slice(0, 100)));
  } catch {}
}

export function getGeneratedQuizzes(): SavedQuizRecord[] {
  try {
    const prefix = getUserStoragePrefix();
    const raw = localStorage.getItem(`sg-${prefix}-generated-quizzes`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export function deleteIncompleteQuizScores(idsToDelete: string[]): void {
  if (!idsToDelete.length) return;
  try {
    const idSet = new Set(idsToDelete);
    const prefix = getUserStoragePrefix();
    const keys = [`sg-${prefix}-quiz-scores`, "sg-quiz-scores"];
    for (const key of keys) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const next = parsed.filter((item: SavedQuizScore) => !idSet.has(item.id));
        localStorage.setItem(key, JSON.stringify(next));
      }
    }
    window.dispatchEvent(new Event("sg-quiz-scores-updated"));
  } catch {}
}

export function getQuizScores(): SavedQuizScore[] {
  try {
    const prefix = getUserStoragePrefix();
    const raw =
      localStorage.getItem(`sg-${prefix}-quiz-scores`) ||
      localStorage.getItem("sg-quiz-scores");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export function getLastQuizScore(): SavedQuizScore | null {
  try {
    const prefix = getUserStoragePrefix();
    const raw =
      localStorage.getItem(`sg-${prefix}-quiz-last-result`) ||
      localStorage.getItem("sg-quiz-last-result");
    if (raw) return JSON.parse(raw);
  } catch {}
  return null;
}

export function getCourseQuizScore(courseName: string): SavedQuizScore | null {
  try {
    const prefix = getUserStoragePrefix();
    const courseKey = `sg-${prefix}-quiz-course-${courseName.toLowerCase().trim()}`;
    const raw = localStorage.getItem(courseKey);
    if (raw) return JSON.parse(raw);
  } catch {}
  return null;
}
