import { describe, expect, it } from "vitest";
import { getFileOpenErrorFeedback } from "@/lib/chapter-file-error";

describe("getFileOpenErrorFeedback", () => {
  it("maps 401 to sign-in prompt with signin action", () => {
    const res = getFileOpenErrorFeedback(401);
    expect(res.message).toMatch(/sign in again/i);
    expect(res.actionType).toBe("signin");
  });

  it("maps 403 to join-to-view message with join action", () => {
    const res = getFileOpenErrorFeedback(403);
    expect(res.message).toMatch(/join this course/i);
    expect(res.actionType).toBe("join");
  });

  it("maps 404 to missing-file message with reupload action", () => {
    const res = getFileOpenErrorFeedback(404);
    expect(res.message).toMatch(/missing on the server/i);
    expect(res.actionType).toBe("reupload");
  });

  it("maps 5xx to server-error message with retry action", () => {
    const res = getFileOpenErrorFeedback(503);
    expect(res.message).toMatch(/server error/i);
    expect(res.actionType).toBe("retry");
  });
});
