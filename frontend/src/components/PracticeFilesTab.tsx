import { useEffect, useRef, useState } from "react";
import {
  ExternalLink,
  FileText,
  Link2,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { browseService } from "@/lib/api/services";
import type { Course, PracticeFileItem, Topic } from "@/lib/api/types";
import { cn } from "@/lib/utils";
import { getStoredAccessToken } from "@/lib/api/client";

export function PracticeFilesTab({
  course,
  topics,
}: {
  course: Course;
  topics: Topic[];
}) {
  const [files, setFiles] = useState<PracticeFileItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [titleInput, setTitleInput] = useState("");
  const [fileTypeInput, setFileTypeInput] = useState<"PROBLEM_SHEET" | "PAST_EXAM">("PROBLEM_SHEET");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [linkedTopicIds, setLinkedTopicIds] = useState<number[]>([]);
  const [editingFileId, setEditingFileId] = useState<number | null>(null);
  const [editingTopicIds, setEditingTopicIds] = useState<number[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isRealId =
    course.id &&
    !String(course.id).startsWith("course-") &&
    !String(course.id).startsWith("c-");

  const loadFiles = async () => {
    if (!isRealId) return;
    setLoading(true);
    try {
      const list = await browseService.getPracticeFiles(course.id);
      setFiles(list);
    } catch {
      setFiles([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFiles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course.id]);

  const toggleLinkedTopic = (id: number, list: number[], setList: (next: number[]) => void) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isRealId) {
      toast.error("Save/enroll this course on the server first to upload practice files.");
      return;
    }
    if (!selectedFile) {
      toast.warning("Please choose a PDF file to upload.");
      return;
    }
    setUploading(true);
    try {
      const created = await browseService.uploadPracticeFile(course.id, {
        file: selectedFile,
        title: titleInput.trim() || undefined,
        fileType: fileTypeInput,
        linkedTopicIds,
      });
      setFiles((prev) => [created, ...prev]);
      setTitleInput("");
      setSelectedFile(null);
      setLinkedTopicIds([]);
      setShowUploadForm(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
      toast.success("Practice file uploaded!");
    } catch (err: any) {
      toast.error(err?.message || "Failed to upload practice file.");
    } finally {
      setUploading(false);
    }
  };

  const handleSaveLinks = async (fileId: number) => {
    try {
      const updated = await browseService.updatePracticeFile(course.id, fileId, {
        linkedTopicIds: editingTopicIds,
      });
      setFiles((prev) => prev.map((f) => (f.id === fileId ? updated : f)));
      setEditingFileId(null);
      toast.success("Topic links updated!");
    } catch (err: any) {
      toast.error(err?.message || "Failed to update topic links.");
    }
  };

  const handleOpenFile = async (pf: PracticeFileItem) => {
    try {
      const url = browseService.getPracticeFileDownloadUrl(course.id, pf.id);
      const token = getStoredAccessToken();
      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error("Could not open practice file.");
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, "_blank", "noopener,noreferrer");
    } catch (err: any) {
      toast.error(err?.message || "Could not open PDF.");
    }
  };

  const handleDelete = async (fileId: number) => {
    try {
      await browseService.deletePracticeFile(course.id, fileId);
      setFiles((prev) => prev.filter((f) => f.id !== fileId));
      toast.success("Practice file deleted.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete practice file.");
    }
  };

  const topicNameById = new Map<number, string>();
  topics.forEach((t) => {
    if (typeof t.id === "number") topicNameById.set(t.id, t.name);
  });

  return (
    <div className="space-y-4 pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Upload problem sheets and past exams (PDF) and link them to course topics.
        </p>
        <Button
          size="sm"
          variant={showUploadForm ? "outline" : "magic"}
          className="h-8 gap-1.5 rounded-xl text-xs font-semibold"
          onClick={() => setShowUploadForm((v) => !v)}
        >
          <Plus className="h-3.5 w-3.5" />
          {showUploadForm ? "Cancel" : "Upload Problem Sheet / Past Exam"}
        </Button>
      </div>

      {showUploadForm && (
        <form
          onSubmit={handleUpload}
          className="rounded-xl border border-primary/30 bg-muted/30 p-4 space-y-3"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Title (optional)</Label>
              <Input
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="e.g. Midterm 2024 Past Exam"
                className="h-9 rounded-lg text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">File Type</Label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { value: "PROBLEM_SHEET", label: "Problem Sheet" },
                    { value: "PAST_EXAM", label: "Past Exam" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setFileTypeInput(opt.value)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition",
                      fileTypeInput === opt.value
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-background text-muted-foreground hover:bg-muted"
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">PDF File</Label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              className="block w-full text-xs text-muted-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-primary/10 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-primary hover:file:bg-primary/20"
            />
          </div>

          {topics.length > 0 && (
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Link to Topics</Label>
              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                {topics
                  .filter((t) => typeof t.id === "number")
                  .map((t) => {
                    const active = linkedTopicIds.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => toggleLinkedTopic(t.id, linkedTopicIds, setLinkedTopicIds)}
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-muted-foreground hover:bg-muted"
                        )}
                      >
                        {t.name}
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <Button type="submit" size="sm" variant="magic" disabled={uploading} className="gap-1.5 rounded-xl text-xs">
              {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              Upload PDF
            </Button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-10 text-xs text-muted-foreground gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading practice files...
        </div>
      ) : files.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border p-8 text-center">
          <FileText className="h-8 w-8 text-muted-foreground/60 mb-2" />
          <p className="text-sm font-semibold">No practice files yet</p>
          <p className="text-xs text-muted-foreground mt-1 max-w-sm">
            Upload problem sheets or past exam PDFs and link them to topics to track your practice.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {files.map((pf) => {
            const isPastExam = pf.fileType === "PAST_EXAM";
            const isEditingLinks = editingFileId === pf.id;
            return (
              <div
                key={pf.id}
                className="rounded-xl border border-border/70 bg-card p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="h-4 w-4 text-primary shrink-0" />
                    <span className="text-sm font-semibold truncate">{pf.title}</span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0",
                        isPastExam
                          ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                          : "bg-primary/10 text-primary"
                      )}
                    >
                      {isPastExam ? "Past Exam" : "Problem Sheet"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 text-xs rounded-lg"
                      onClick={() => handleOpenFile(pf)}
                    >
                      <ExternalLink className="h-3 w-3" /> Open PDF
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 gap-1 text-xs rounded-lg"
                      onClick={() => {
                        if (isEditingLinks) {
                          setEditingFileId(null);
                        } else {
                          setEditingFileId(pf.id);
                          setEditingTopicIds(pf.linkedTopicIds || []);
                        }
                      }}
                    >
                      <Link2 className="h-3 w-3" /> Link Topics
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      onClick={() => handleDelete(pf.id)}
                      aria-label="Delete practice file"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {pf.linkedTopicIds && pf.linkedTopicIds.length > 0 && !isEditingLinks && (
                  <div className="flex flex-wrap gap-1.5">
                    {pf.linkedTopicIds.map((tid) => (
                      <span
                        key={tid}
                        className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                      >
                        {topicNameById.get(tid) || `Topic #${tid}`}
                      </span>
                    ))}
                  </div>
                )}

                {isEditingLinks && (
                  <div className="pt-2 border-t border-border/50 space-y-2">
                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                      {topics
                        .filter((t) => typeof t.id === "number")
                        .map((t) => {
                          const active = editingTopicIds.includes(t.id);
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() =>
                                toggleLinkedTopic(t.id, editingTopicIds, setEditingTopicIds)
                              }
                              className={cn(
                                "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition",
                                active
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-background text-muted-foreground hover:bg-muted"
                              )}
                            >
                              {t.name}
                            </button>
                          );
                        })}
                    </div>
                    <div className="flex justify-end gap-1.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs"
                        onClick={() => setEditingFileId(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        variant="magic"
                        className="h-7 text-xs"
                        onClick={() => handleSaveLinks(pf.id)}
                      >
                        Save Links
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
