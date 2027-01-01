import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteExam, loadExams, saveExam, saveExams } from "@/lib/exam";

vi.mock("@/lib/api/client", () => ({
  getStoredAccessToken: () => null,
}));

describe("exam local storage composite key (course + type)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("keeps Midterm and Final separately for the same course and updates only the matching type", () => {
    saveExam({
      course: "Operating Systems",
      type: "Midterm",
      date: "2026-12-20",
      professor: "Dr. Smith",
    });
    saveExam({
      course: "Operating Systems",
      type: "Final",
      date: "2027-01-15",
      professor: "Dr. Smith",
    });

    let all = loadExams();
    expect(all).toHaveLength(2);
    expect(all.map((e) => e.type).sort()).toEqual(["Final", "Midterm"]);

    // Updating Final must not overwrite Midterm
    saveExam({
      course: "Operating Systems",
      type: "Final",
      date: "2027-01-20",
      professor: "Dr. Smith",
    });

    all = loadExams();
    expect(all).toHaveLength(2);
    expect(all.find((e) => e.type === "Midterm")?.date).toBe("2026-12-20");
    expect(all.find((e) => e.type === "Final")?.date).toBe("2027-01-20");

    // Deleting Final by id keeps Midterm intact
    const finalId = all.find((e) => e.type === "Final")!.id!;
    deleteExam(finalId);
    all = loadExams();
    expect(all).toHaveLength(1);
    expect(all[0].type).toBe("Midterm");
  });
});
