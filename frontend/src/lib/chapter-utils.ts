import type { Topic } from "./api/types";

export interface TopicKeyTerm {
  term: string;
  definition: string;
}

export interface TopicQuickCheckQuestion {
  question: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
}

export interface TopicReviewData {
  keyPoints: string[];
  keyTerms: TopicKeyTerm[];
  quickCheckQuestion: TopicQuickCheckQuestion | null;
}

export function getTopicMinutes(
  topic: Topic,
  mode: "normal" | "survival" = "normal"
): number {
  if (topic.customMinutes && topic.customMinutes > 0) {
    return topic.customMinutes;
  }
  const complexity = (topic.complexity || "medium").toLowerCase().trim();
  if (mode === "survival") {
    if (complexity === "light") return 3;
    if (complexity === "heavy") return 10;
    return 5;
  }
  if (complexity === "light") return 5;
  if (complexity === "heavy") return 15;
  return 10;
}

export function extractTopicReviewData(topic: Topic, topicIdx: number): TopicReviewData {
  let parsedJson: any = null;
  if (topic.reviewDataJson) {
    try {
      parsedJson = JSON.parse(topic.reviewDataJson);
    } catch {}
  }

  const rawKeyPoints =
    (Array.isArray(topic.keyPoints) && topic.keyPoints.length > 0 ? topic.keyPoints : null) ||
    (Array.isArray(parsedJson?.keyPoints) && parsedJson.keyPoints.length > 0 ? parsedJson.keyPoints : null);

  const rawKeyTerms =
    (Array.isArray(topic.keyTerms) && topic.keyTerms.length > 0 ? topic.keyTerms : null) ||
    (Array.isArray(parsedJson?.keyTerms) && parsedJson.keyTerms.length > 0 ? parsedJson.keyTerms : null);

  const rawQuickCheck = topic.quickCheckQuestion || parsedJson?.quickCheckQuestion || null;

  const subtopicsFallback = extractTopicSubtopics(topic, topicIdx);

  const keyPoints: string[] = rawKeyPoints
    ? rawKeyPoints.map((kp: any) => String(kp).trim()).filter(Boolean).slice(0, 5)
    : subtopicsFallback
        .map((s) => (s.explanation ? `${s.title}: ${s.explanation}` : s.title))
        .slice(0, 5);

  const keyTerms: TopicKeyTerm[] = rawKeyTerms
    ? rawKeyTerms
        .map((kt: any) => ({
          term: String(kt?.term || "").trim(),
          definition: String(kt?.definition || "").trim(),
        }))
        .filter((kt: TopicKeyTerm) => kt.term.length > 0)
    : subtopicsFallback.slice(0, 4).map((s) => ({
        term: s.title,
        definition: s.explanation || `Core concept in ${topic.name}.`,
      }));

  let quickCheckQuestion: TopicQuickCheckQuestion | null = null;
  if (rawQuickCheck && rawQuickCheck.question) {
    const opts = Array.isArray(rawQuickCheck.options)
      ? rawQuickCheck.options.map((o: any) => String(o).trim()).filter(Boolean)
      : [];
    const idx = Number(rawQuickCheck.correctOptionIndex ?? rawQuickCheck.correct_option_index ?? 0);
    quickCheckQuestion = {
      question: String(rawQuickCheck.question).trim(),
      options: opts,
      correctOptionIndex: opts.length > 0 ? Math.max(0, Math.min(opts.length - 1, idx)) : 0,
      explanation: String(rawQuickCheck.explanation || "").trim(),
    };
  }

  return {
    keyPoints,
    keyTerms,
    quickCheckQuestion,
  };
}

export interface TopicSubtopicItem {
  id: string;
  title: string;
  explanation: string;
}

export interface ChapterFileGroup {
  id: string;
  chapterNumber: number;
  fileName: string;
  chapterTitle: string;
  durationMinutes: number;
  slideCount?: number;
  topics: Topic[];
}

function findAnalysisInExcerpt(topicTitle: string, excerpt: string): string {
  if (!topicTitle || !excerpt) return "";
  const normTitle = topicTitle.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!normTitle) return "";
  const blocks = excerpt.split(/\n\s*\n+/).map((b) => b.trim()).filter(Boolean);
  for (const block of blocks) {
    const colonIdx = block.indexOf(":");
    if (colonIdx > 0) {
      const header = block.substring(0, colonIdx).toLowerCase().replace(/[^a-z0-9]/g, "");
      if (header.includes(normTitle) || normTitle.includes(header)) {
        return block.substring(colonIdx + 1).trim();
      }
    }
  }
  const lines = excerpt.split("\n").map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    const colonIdx = line.indexOf(":");
    if (colonIdx > 0) {
      const header = line.substring(0, colonIdx).toLowerCase().replace(/[^a-z0-9]/g, "");
      if (header.includes(normTitle) || normTitle.includes(header)) {
        return line.substring(colonIdx + 1).trim();
      }
    }
  }
  return "";
}

export function extractTopicSubtopics(topic: Topic, topicIdx: number): TopicSubtopicItem[] {
  const result: TopicSubtopicItem[] = [];
  const seenTitles = new Set<string>();

  // 1. If topic.subtopics has items
  if (Array.isArray(topic.subtopics) && topic.subtopics.length > 0) {
    topic.subtopics.forEach((sub: any, sIdx: number) => {
      let title = "";
      let explanation = "";

      if (typeof sub === "object" && sub !== null) {
        title = (sub.title || sub.name || `Subtopic ${sIdx + 1}`).trim();
        explanation = (sub.summary || sub.analysis || sub.explanation || sub.description || "").trim();
      } else if (typeof sub === "string") {
        const trimmed = sub.trim();
        const colonIdx = trimmed.indexOf(":");
        if (colonIdx > 0 && colonIdx < 120 && colonIdx < trimmed.length - 1) {
          title = trimmed.substring(0, colonIdx).trim();
          explanation = trimmed.substring(colonIdx + 1).trim();
        } else {
          title = trimmed;
        }
      }

      title = title.replace(/^[-•*]\s*/, "").replace(/^\d+[\.\)]\s*/, "").trim();

      if (title && !seenTitles.has(title.toLowerCase())) {
        seenTitles.add(title.toLowerCase());
        if (!explanation && topic.contentExcerpt) {
          explanation = findAnalysisInExcerpt(title, topic.contentExcerpt);
        }
        result.push({
          id: `sub-${topic.id ?? topicIdx}-${sIdx}`,
          title,
          explanation: explanation || `Core conceptual breakdown, key formulas, and exam preparation takeaways for "${title}".`,
        });
      }
    });
  }

  // 2. If subtopics didn't yield items, parse from contentExcerpt
  if (result.length === 0 && topic.contentExcerpt) {
    const blocks = topic.contentExcerpt
      .split(/\n\s*\n+/)
      .map((b) => b.trim())
      .filter(Boolean);

    blocks.forEach((block, bIdx) => {
      let title = "";
      let explanation = "";
      const colonIdx = block.indexOf(":");
      if (colonIdx > 0 && colonIdx < 120 && colonIdx < block.length - 1) {
        title = block.substring(0, colonIdx).trim();
        explanation = block.substring(colonIdx + 1).trim();
      } else {
        const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
        if (lines.length > 1) {
          title = lines[0];
          explanation = lines.slice(1).join("\n");
        } else {
          title = block.length > 70 ? block.substring(0, 67) + "..." : block;
          explanation = block;
        }
      }

      title = title.replace(/^[-•*]\s*/, "").replace(/^\d+[\.\)]\s*/, "").trim();
      if (title && !seenTitles.has(title.toLowerCase())) {
        seenTitles.add(title.toLowerCase());
        result.push({
          id: `sub-excerpt-${topic.id ?? topicIdx}-${bIdx}`,
          title,
          explanation: explanation || block,
        });
      }
    });
  }

  // 3. Fallback
  if (result.length === 0) {
    result.push({
      id: `sub-core-${topic.id ?? topicIdx}-0`,
      title: `${topic.name} - Core Principles`,
      explanation: topic.contentExcerpt || `Foundational principles, core terminology, definitions, and high-yield examination preparation points for ${topic.name}.`,
    });
  }

  return result;
}

export function groupTopicsIntoChapters(topics: Topic[], courseName?: string): ChapterFileGroup[] {
  if (!topics || topics.length === 0) return [];

  // 1. Group by explicit chapter file tracking (fileName and fileIndex)
  const fileBuckets = new Map<string, { fileName: string; fileIndex: number; topics: Topic[] }>();
  const hasFileMarkers = topics.some((t) => (t.fileName && t.fileName.trim().length > 0) || (t.fileIndex && t.fileIndex > 1));

  if (hasFileMarkers) {
    topics.forEach((t) => {
      let fn = t.fileName?.trim();
      let fi = t.fileIndex;

      if (!fn && (!fi || fi === 1)) {
        fn = `${courseName || "Course"}_Chapter_1.pdf`;
        fi = 1;
      } else if (!fn && fi) {
        fn = `Chapter_${fi}.pdf`;
      } else if (fn && !fi) {
        let existingFi: number | undefined;
        fileBuckets.forEach((b) => {
          if (b.fileName.toLowerCase() === fn!.toLowerCase()) existingFi = b.fileIndex;
        });
        fi = existingFi || (fileBuckets.size + 1);
      }

      const bucketKey = `f_${fi}_${fn}`;
      if (!fileBuckets.has(bucketKey)) {
        fileBuckets.set(bucketKey, { fileName: fn!, fileIndex: fi!, topics: [] });
      }
      fileBuckets.get(bucketKey)!.topics.push({
        ...t,
        fileName: fn,
        fileIndex: fi,
      });
    });

    const groups: ChapterFileGroup[] = [];
    let chapNumber = 1;

    fileBuckets.forEach(({ fileName, topics: fileTopics }) => {
      const totalMins = fileTopics.reduce((sum, t) => sum + (t.durationMinutes || 120), 0);
      const cleanName = fileName.replace(/\.[^/.]+$/, "").replace(/^[_-]+|[_-]+$/g, "");
      const isNamedChapter = /^(chapter|lecture|unit|module|week)\s*\d+/i.test(cleanName);
      const displayTitle = isNamedChapter ? cleanName : `Chapter ${chapNumber}: ${cleanName}`;

      const slideCounts = fileTopics
        .map((t) => Number(t.slideCount || 0))
        .filter((n) => n > 0);
      const slideCount = slideCounts.length > 0 ? Math.max(...slideCounts) : undefined;

      groups.push({
        id: `chap-${chapNumber}-${fileName.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
        chapterNumber: chapNumber,
        fileName,
        chapterTitle: displayTitle,
        durationMinutes: totalMins,
        slideCount,
        topics: fileTopics,
      });
      chapNumber++;
    });

    return groups;
  }

  // 2. Fallback: check if topic titles explicitly indicate chapters (e.g. Chapter 1, Chapter 2)
  const chapterNamed = topics.filter((t) =>
    /^(chapter|lecture|unit|module|week)\s*\d+/i.test(t.name)
  );
  if (chapterNamed.length >= 2) {
    const titleBuckets = new Map<string, { title: string; num: number; topics: Topic[] }>();
    topics.forEach((t) => {
      const match = t.name.match(/^(chapter|lecture|unit|module|week)\s*(\d+)[:\s.-]*(.*)/i);
      const num = match ? parseInt(match[2], 10) : 1;
      const key = `ch_${num}`;
      if (!titleBuckets.has(key)) {
        titleBuckets.set(key, {
          title: match ? `${match[1]} ${match[2]}${match[3] ? `: ${match[3].trim()}` : ""}` : `Chapter ${num}`,
          num,
          topics: [],
        });
      }
      titleBuckets.get(key)!.topics.push(t);
    });

    const groups: ChapterFileGroup[] = [];
    let idx = 1;
    titleBuckets.forEach(({ title, num, topics: fileTopics }) => {
      const totalMins = fileTopics.reduce((sum, t) => sum + (t.durationMinutes || 120), 0);
      const slideCounts = fileTopics.map((t) => Number(t.slideCount || 0)).filter((n) => n > 0);
      const slideCount = slideCounts.length > 0 ? Math.max(...slideCounts) : undefined;
      const fn = `Chapter_${num}.pdf`;
      groups.push({
        id: `chap-${idx}-${fn}`,
        chapterNumber: idx,
        fileName: fn,
        chapterTitle: title,
        durationMinutes: totalMins,
        slideCount,
        topics: fileTopics.map((t) => ({ ...t, fileName: fn, fileIndex: idx })),
      });
      idx++;
    });
    return groups;
  }

  // 3. Fallback: single chapter for initial material
  const totalMins = topics.reduce((sum, t) => sum + (t.durationMinutes || 120), 0);
  const slideCounts = topics.map((t) => Number(t.slideCount || 0)).filter((n) => n > 0);
  const slideCount = slideCounts.length > 0 ? Math.max(...slideCounts) : undefined;
  const defaultFn = `${courseName || "Course_Material"}_Chapter_1.pdf`;
  return [
    {
      id: "chap-1-default",
      chapterNumber: 1,
      fileName: defaultFn,
      chapterTitle: `Chapter 1: ${courseName || "Course Material"}`,
      durationMinutes: totalMins,
      slideCount,
      topics: topics.map((t) => ({ ...t, fileName: defaultFn, fileIndex: 1 })),
    },
  ];
}
