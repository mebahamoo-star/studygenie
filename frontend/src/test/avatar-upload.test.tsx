import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { UserAvatar } from "@/components/UserAvatar";
import { ProfileSection } from "@/features/settings/sections/ProfileSection";
import { MAX_AVATAR_SIZE_BYTES, type ProfileSettings } from "@/features/settings/constants/settingsConstants";
import { settingsApi } from "@/features/settings/api/settingsApi";
import { settingsAxiosClient } from "@/features/settings/api/axiosClient";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

describe("UserAvatar component", () => {
  it("renders image with object-cover and falls back to initials on error", () => {
    const { rerender } = render(
      <UserAvatar avatarUrl="/uploads/avatars/1-abc.jpg?v=123" name="Renad Ali" />,
    );

    const img = screen.getByRole("img", { name: "Renad Ali" });
    expect(img).toHaveAttribute("src", "/uploads/avatars/1-abc.jpg?v=123");
    expect(img.className).toContain("object-cover");

    fireEvent.error(img);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("RA")).toBeInTheDocument();

    // Updating avatarUrl resets error state and shows new image
    rerender(<UserAvatar avatarUrl="/uploads/avatars/1-def.jpg?v=456" name="Renad Ali" />);
    const nextImg = screen.getByRole("img", { name: "Renad Ali" });
    expect(nextImg).toHaveAttribute("src", "/uploads/avatars/1-def.jpg?v=456");
  });
});

describe("ProfileSection avatar validation and upload", () => {
  const baseProfile: ProfileSettings = {
    displayName: "Renad Ali",
    email: "renad@ksu.edu.sa",
    universityId: "ksu",
    collegeId: "ccis",
    avatarUrl: null,
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects invalid file types and files larger than 5 MB", () => {
    const onShowToast = vi.fn();
    render(
      <ProfileSection
        profile={baseProfile}
        isRtl={false}
        onSaveProfile={vi.fn()}
        onUploadAvatar={vi.fn()}
        onRemoveAvatar={vi.fn()}
        onDirtyChange={vi.fn()}
        onShowToast={onShowToast}
      />,
    );

    const fileInput = screen.getByLabelText("profile.uploadPhoto") as HTMLInputElement;

    const badTypeFile = new File(["hello"], "notes.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [badTypeFile] } });
    expect(onShowToast).toHaveBeenCalledWith(
      "error",
      "Only PNG, JPG, and WebP images are allowed.",
    );

    const bigFile = new File(["x"], "huge.png", { type: "image/png" });
    Object.defineProperty(bigFile, "size", { value: MAX_AVATAR_SIZE_BYTES + 1 });
    fireEvent.change(fileInput, { target: { files: [bigFile] } });
    expect(onShowToast).toHaveBeenCalledWith("error", "validation.invalidSize");
  });

  it("calls onRemoveAvatar and shows confirmation toast", async () => {
    const onRemoveAvatar = vi.fn().mockResolvedValue(undefined);
    const onShowToast = vi.fn();

    render(
      <ProfileSection
        profile={{ ...baseProfile, avatarUrl: "/uploads/avatars/1-abc.jpg?v=1" }}
        isRtl={false}
        onSaveProfile={vi.fn()}
        onUploadAvatar={vi.fn()}
        onRemoveAvatar={onRemoveAvatar}
        onDirtyChange={vi.fn()}
        onShowToast={onShowToast}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "profile.removePhoto" }));

    await waitFor(() => {
      expect(onRemoveAvatar).toHaveBeenCalledTimes(1);
      expect(onShowToast).toHaveBeenCalledWith("success", "Profile photo removed");
    });
  });

  it("sends FormData with avatar field on settingsApi.uploadAvatar", async () => {
    localStorage.setItem("sg_access_token", "fake-jwt");
    const postSpy = vi.spyOn(settingsAxiosClient, "post").mockResolvedValue({
      data: { data: { id: 1, fullName: "Renad", email: "r@ksu.edu.sa", avatarUrl: "/uploads/avatars/1-new.jpg?v=999" } },
    });

    const blob = new Blob(["fake-jpg"], { type: "image/jpeg" });
    const res = await settingsApi.uploadAvatar(blob);

    expect(postSpy).toHaveBeenCalledTimes(1);
    const [url, body] = postSpy.mock.calls[0]!;
    expect(url).toBe("/api/users/me/avatar");
    expect(body).toBeInstanceOf(FormData);
    expect((body as FormData).get("avatar")).toBeInstanceOf(File);
    expect(res.avatarUrl).toBe("/uploads/avatars/1-new.jpg?v=999");

    localStorage.removeItem("sg_access_token");
  });
});
