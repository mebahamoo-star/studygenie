import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { groupTopicsIntoChapters, extractTopicSubtopics, extractTopicReviewData, getTopicMinutes } from "@/lib/chapter-utils";
import type { Topic } from "@/lib/api/types";

describe("Chapter & Reading Mode Utils (Courses Redesign)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const sampleTopics: Topic[] = [
    {
      id: 101,
      name: "Binary Search Trees",
      durationMinutes: 720,
      fileName: "Chapter_1_Trees.pdf",
      fileIndex: 1,
      subtopics: [
        { title: "BST Invariant", summary: "Left subtree < root < right subtree." },
        { title: "Tree Traversal", summary: "In-order traversal yields sorted keys." },
      ],
    },
    {
      id: 102,
      name: "AVL Balancing",
      durationMinutes: 60,
      fileName: "Chapter_2_AVL.pdf",
      fileIndex: 2,
      subtopics: ["Rotations: Single and double rotations restore height balance."],
    },
  ];

  it("groups topics into chapters by fileName and calculates total duration in minutes", () => {
    const chapters = groupTopicsIntoChapters(sampleTopics, "Data Structures");
    expect(chapters).toHaveLength(2);
    expect(chapters[0].chapterNumber).toBe(1);
    expect(chapters[0].durationMinutes).toBe(720);
    expect(chapters[0].topics).toHaveLength(1);
    expect(chapters[1].chapterNumber).toBe(2);
    expect(chapters[1].fileName).toBe("Chapter_2_AVL.pdf");
  });

  it("extracts subtopics and explanations cleanly for Reading Mode", () => {
    const subs1 = extractTopicSubtopics(sampleTopics[0], 0);
    expect(subs1).toHaveLength(2);
    expect(subs1[0].title).toBe("BST Invariant");
    expect(subs1[0].explanation).toContain("Left subtree");

    const subs2 = extractTopicSubtopics(sampleTopics[1], 1);
    expect(subs2).toHaveLength(1);
    expect(subs2[0].title).toBe("Rotations");
    expect(subs2[0].explanation).toContain("Single and double rotations");
  });

  it("assigns deterministic minutes in Normal (5/10/15) and Survival (3/5/10) modes and respects customMinutes", () => {
    const light: Topic = { id: 1, name: "Intro", complexity: "light" };
    const med: Topic = { id: 2, name: "Trees", complexity: "medium" };
    const heavy: Topic = { id: 3, name: "Graphs", complexity: "heavy" };
    const custom: Topic = { id: 4, name: "DP", complexity: "heavy", customMinutes: 25 };

    expect(getTopicMinutes(light, "normal")).toBe(5);
    expect(getTopicMinutes(med, "normal")).toBe(10);
    expect(getTopicMinutes(heavy, "normal")).toBe(15);

    expect(getTopicMinutes(light, "survival")).toBe(3);
    expect(getTopicMinutes(med, "survival")).toBe(5);
    expect(getTopicMinutes(heavy, "survival")).toBe(10);

    expect(getTopicMinutes(custom, "normal")).toBe(25);
    expect(getTopicMinutes(custom, "survival")).toBe(25);
  });

  it("extracts review keyPoints, keyTerms, and quickCheckQuestion from reviewDataJson", () => {
    const topicWithReview: Topic = {
      id: 10,
      name: "Hashing",
      reviewDataJson: JSON.stringify({
        keyPoints: ["O(1) average lookup", "Collisions handled via chaining or probing", "Load factor < 0.75"],
        keyTerms: [{ term: "Load Factor", definition: "Ratio of stored keys to table buckets." }],
        quickCheckQuestion: {
          question: "What is average lookup time in a hash table?",
          options: ["O(1)", "O(log n)", "O(n)", "O(n^2)"],
          correctOptionIndex: 0,
          explanation: "Direct index computation gives O(1) expected time.",
        },
      }),
    };

    const review = extractTopicReviewData(topicWithReview, 0);
    expect(review.keyPoints).toHaveLength(3);
    expect(review.keyTerms[0].term).toBe("Load Factor");
    expect(review.quickCheckQuestion?.correctOptionIndex).toBe(0);
  });
});
