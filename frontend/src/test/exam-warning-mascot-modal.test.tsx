import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ExamWarningMascotModal } from "@/components/ExamWarningMascotModal";

describe("ExamWarningMascotModal", () => {
  it("does not render when open is false", () => {
    render(<ExamWarningMascotModal open={false} onOpenChange={vi.fn()} />);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("img", { name: /exam warning mascot/i })
    ).not.toBeInTheDocument();
  });

  it("renders a frameless centered genie overlay and dismisses on backdrop click, close button, or Escape", () => {
    const onOpenChange = vi.fn();
    render(<ExamWarningMascotModal open={true} onOpenChange={onOpenChange} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveClass(
      "fixed",
      "inset-0",
      "z-50",
      "flex",
      "flex-col",
      "items-center",
      "justify-center",
      "bg-black/30",
      "backdrop-blur-[2px]"
    );

    const img = screen.getByRole("img", {
      name: /Urgent StudyGenie exam warning mascot/i,
    });
    expect(img).toHaveAttribute("src", "/assets/genie-late.webp");
    expect(img).toHaveClass(
      "w-64",
      "h-64",
      "sm:w-72",
      "sm:h-72",
      "object-contain",
      "select-none",
      "pointer-events-none"
    );
    expect(img.parentElement).toBe(dialog);

    expect(
      screen.getByText("Exam is approaching! Time is running out!")
    ).toBeInTheDocument();

    fireEvent.click(dialog);
    expect(onOpenChange).toHaveBeenCalledWith(false);

    onOpenChange.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Close alert" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    onOpenChange.mockClear();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("formats optional courseName and daysRemaining into the compact pill", () => {
    render(
      <ExamWarningMascotModal
        open={true}
        onOpenChange={vi.fn()}
        courseName="Algorithms"
        daysRemaining={1}
      />
    );

    expect(
      screen.getByText(
        "Algorithms: Exam is approaching! Time is running out! (1d left)"
      )
    ).toBeInTheDocument();
  });
});
