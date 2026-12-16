import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowRight, Check, ChevronLeft, Globe, GraduationCap, Landmark, Plus, Search, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { Genie, GenieLogo } from "@/components/Genie";
import { ThemeToggle } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useApp } from "@/lib/app-state";
import { browseService } from "@/lib/api/services";
import { saveUserCourses, saveUserAcademicProfile } from "@/lib/courses-util";
import type { Course, University } from "@/lib/api/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/onboarding")({
  head: () => ({
    meta: [
      { title: "Set up your studies — StudyGenie" },
      { name: "description", content: "Pick your university, college, major and courses." },
      { property: "og:title", content: "Set up your studies — StudyGenie" },
      { property: "og:description", content: "Pick your university, college, major and courses." },
    ],
  }),
  component: Onboarding,
});

const steps = ["University", "College", "Major", "Courses"];

const collegeSuggestions = [
  "College of Computer and Information Sciences",
  "College of Engineering",
  "College of Business Administration",
  "College of Medicine",
  "College of Science",
  "College of Pharmacy",
  "College of Nursing",
  "College of Architecture and Planning",
  "College of Law and Political Science",
  "College of Humanities and Social Sciences",
  "College of Education",
  "College of Applied Medical Sciences",
];

const majorSuggestions = [
  "Computer Science",
  "Software Engineering",
  "Artificial Intelligence",
  "Cybersecurity",
  "Computer Information Systems",
  "Computer Engineering",
  "Electrical Engineering",
  "Mechanical Engineering",
  "Civil Engineering",
  "Medicine",
  "Pharmacy",
  "Nursing",
  "Business Administration",
  "Accounting",
  "Finance",
  "Architecture",
];

function Onboarding() {
  const nav = useNavigate();
  const { lang, setLang } = useApp();
  const isAr = lang === "ar";
  const uniLabel = (u?: { name: string; nameAr?: string | null } | null) =>
    !u ? "" : isAr ? u.nameAr || u.name : u.name;
  const colLabel = (c?: { name: string; nameAr?: string | null } | null) =>
    !c ? "" : isAr ? c.nameAr || c.name : c.name;

  const [step, setStep] = useState(0);
  const [q, setQ] = useState("");

  const [uniList, setUniList] = useState<{ id?: number | string; name: string; nameAr?: string | null; type?: string | null }[]>([]);
  const [selectedUni, setSelectedUni] = useState<{ id?: number | string; name: string; nameAr?: string | null; type?: string | null } | null>(null);
  const [customUni, setCustomUni] = useState("");
  const [savingUni, setSavingUni] = useState(false);

  const [colList, setColList] = useState<{ id?: number | string; name: string; nameAr?: string | null }[]>([]);
  const [selectedCol, setSelectedCol] = useState<{ id?: number | string; name: string; nameAr?: string | null } | null>(null);
  const [customCol, setCustomCol] = useState("");
  const [savingCol, setSavingCol] = useState(false);

  const [selectedMajor, setSelectedMajor] = useState<string>("");
  const [customMajor, setCustomMajor] = useState("");

  const [picked, setPicked] = useState<string[]>([]);
  const [courseList, setCourseList] = useState<Course[]>([]);
  const [customCourse, setCustomCourse] = useState("");

  useEffect(() => {
    browseService
      .getUniversities()
      .then((data) => {
        if (data && data.length > 0) {
          setUniList(data);
        }
      })
      .catch(() => {});
  }, []);

  const handleSelectUni = (u: { id?: number | string; name: string; nameAr?: string | null; type?: string | null }) => {
    setSelectedUni(u);
    setSelectedCol(null);
    setCustomUni("");
    if (u.id && !String(u.id).startsWith("uni-")) {
      browseService
        .getColleges(u.id)
        .then((cols) => {
          setColList(cols && cols.length > 0 ? cols : []);
        })
        .catch(() => setColList([]));
    }
  };

  const handleAddCustomUni = async (nameToUse?: string) => {
    const trimmed = (nameToUse || customUni || q).trim();
    if (!trimmed) return;

    // Check if already in list
    const existing = uniList.find(
      (u) =>
        u.name.toLowerCase() === trimmed.toLowerCase() ||
        (u.nameAr && u.nameAr.toLowerCase() === trimmed.toLowerCase())
    );
    if (existing) {
      handleSelectUni(existing);
      setCustomUni("");
      setQ("");
      return;
    }

    setSavingUni(true);
    try {
      const created = await browseService.createUniversity(trimmed);
      setUniList((prev) => [created, ...prev.filter((u) => u.name.toLowerCase() !== created.name.toLowerCase())]);
      setSelectedUni(created);
      setCustomUni("");
      setQ("");
      toast.success(`University "${created.name}" saved to database! ✨`);
      if (created.id) {
        browseService.getColleges(created.id).then((cols) => setColList(cols || [])).catch(() => {});
      }
    } catch (err) {
      console.warn("Could not save university to DB:", err);
      const fallback = { id: `uni-${Date.now()}`, name: trimmed };
      setUniList((prev) => [fallback, ...prev]);
      setSelectedUni(fallback);
      setCustomUni("");
      setQ("");
    } finally {
      setSavingUni(false);
    }
  };

  const handleSelectCol = (c: { id?: number | string; name: string }) => {
    setSelectedCol(c);
    setCustomCol("");
    if (c.id && !String(c.id).startsWith("col-")) {
      browseService
        .getCourses(c.id)
        .then((cs) => {
          if (cs && cs.length > 0) {
            setCourseList(cs);
          }
        })
        .catch(() => {});
    }
  };

  const handleAddCustomCol = async (nameToUse?: string) => {
    const trimmed = (nameToUse || customCol).trim();
    if (!trimmed) return;

    const existing = colList.find((c) => c.name.toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      handleSelectCol(existing);
      setCustomCol("");
      return;
    }

    setSavingCol(true);
    try {
      // Ensure university exists in DB first
      let currentUniId = selectedUni?.id;
      if (!currentUniId || String(currentUniId).startsWith("uni-")) {
        if (selectedUni?.name) {
          const savedUni = await browseService.createUniversity(selectedUni.name);
          setSelectedUni(savedUni);
          currentUniId = savedUni.id;
        }
      }

      if (currentUniId && !String(currentUniId).startsWith("uni-")) {
        const created = await browseService.createCollege(currentUniId, trimmed);
        setColList((prev) => [created, ...prev.filter((c) => c.name.toLowerCase() !== created.name.toLowerCase())]);
        setSelectedCol(created);
        setCustomCol("");
        toast.success(`College "${created.name}" saved to database! ✨`);
        browseService.getCourses(created.id).then((cs) => setCourseList(cs || [])).catch(() => {});
        return;
      }
    } catch (err) {
      console.warn("Could not save college to DB:", err);
    } finally {
      setSavingCol(false);
    }

    const fallback = { id: `col-${Date.now()}`, name: trimmed };
    setColList((prev) => [fallback, ...prev]);
    setSelectedCol(fallback);
    setCustomCol("");
  };

  const handlePickCollegeSuggestion = async (name: string) => {
    await handleAddCustomCol(name);
  };

  const handlePickMajor = (major: string) => {
    setSelectedMajor(major);
    setCustomMajor("");
  };

  const handleAddCustomMajor = () => {
    const trimmed = customMajor.trim();
    if (!trimmed) return;
    setSelectedMajor(trimmed);
  };

  const addCustomCourse = async () => {
    const trimmed = customCourse.trim();
    if (!trimmed) return;

    const existing = courseList.find((c) => c.name.toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      if (!picked.includes(String(existing.id))) setPicked((p) => [...p, String(existing.id)]);
      setCustomCourse("");
      return;
    }

    if (selectedCol?.id && !String(selectedCol.id).startsWith("col-")) {
      try {
        const created = await browseService.createCourse(selectedCol.id, trimmed);
        setCourseList((prev) => [created, ...prev]);
        setPicked((p) => [...p, String(created.id)]);
        setCustomCourse("");
        return;
      } catch {}
    }

    const fallbackCourse: Course = {
      id: `c-${Date.now()}`,
      code: "",
      name: trimmed,
      status: "none",
    };
    setCourseList((prev) => [fallbackCourse, ...prev]);
    setPicked((p) => [...p, String(fallbackCourse.id)]);
    setCustomCourse("");
  };

  const persistSelections = async () => {
    try {
      let finalUni = selectedUni;
      if (selectedUni && String(selectedUni.id).startsWith("uni-")) {
        try {
          finalUni = await browseService.createUniversity(selectedUni.name);
        } catch {}
      }

      let finalCol = selectedCol;
      if (selectedCol && String(selectedCol.id).startsWith("col-") && finalUni?.id && !String(finalUni.id).startsWith("uni-")) {
        try {
          finalCol = await browseService.createCollege(finalUni.id, selectedCol.name);
        } catch {}
      }

      if (finalUni?.id && !String(finalUni.id).startsWith("uni-")) {
        await browseService
          .setMyAcademic(
            finalUni.id,
            finalCol?.id && !String(finalCol.id).startsWith("col-") ? finalCol.id : undefined,
            selectedMajor || undefined,
          )
          .catch(() => browseService.setMyUniversity(finalUni!.id!).catch(() => {}));
      }

      const selectedCoursesData = courseList.filter((c) => picked.includes(String(c.id)));
      if (selectedCoursesData.length > 0) {
        saveUserCourses(selectedCoursesData);
        await browseService.syncEnrolledCourses(selectedCoursesData.map((c) => c.id || c.name)).catch(() => {});
      }
      saveUserAcademicProfile({
        uni: finalUni || undefined,
        col: finalCol || undefined,
        major: selectedMajor ? { name: selectedMajor } : undefined,
      });
    } catch {}
  };

  const handleSkip = async () => {
    await persistSelections();
    toast.info("Setup skipped. You can add courses anytime from the Courses page! ✨");
    nav({ to: "/dashboard" });
  };

  const handleFinish = async () => {
    await persistSelections();
    if (picked.length > 0) {
      toast.success("Profile setup complete! Welcome to StudyGenie ✨");
    } else {
      toast.info("Welcome to StudyGenie! You can add courses anytime ✨");
    }
    nav({ to: "/dashboard" });
  };

  const row = (active: boolean) =>
    cn(
      "flex w-full items-center justify-between rounded-xl border bg-card px-4 py-3 text-left font-semibold transition hover:border-primary",
      active && "border-primary ring-2 ring-primary/30"
    );

  const isNextDisabled = () => {
    if (step === 0) return !selectedUni && !customUni.trim();
    if (step === 1) return !selectedCol && !customCol.trim();
    if (step === 2) return !selectedMajor && !customMajor.trim();
    if (step === 3) return false;
    return false;
  };

  return (
    <div className="min-h-screen bg-gradient-hero">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-6 py-6">
        <Link to="/">
          <GenieLogo />
        </Link>
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleSkip}
            className="text-xs font-semibold text-muted-foreground hover:text-foreground border border-border/60 hover:border-border rounded-xl px-3 h-8.5"
          >
            Skip for now
            <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
          </Button>
          <ThemeToggle />
        </div>
      </header>
      <div className="mx-auto max-w-2xl px-6 pb-16">
        <div className="mb-8 flex items-center gap-3">
          {steps.map((s, i) => (
            <div key={s} className="flex flex-1 items-center gap-2">
              <span
                className={cn(
                  "grid h-8 w-8 place-items-center rounded-full text-sm font-bold",
                  i <= step
                    ? "bg-gradient-magic text-primary-foreground"
                    : "bg-muted text-muted-foreground"
                )}
              >
                {i < step ? <Check className="h-4 w-4" /> : i + 1}
              </span>
              <span className="text-xs font-bold sm:text-sm">{s}</span>
              {i < steps.length - 1 && (
                <div className={cn("h-1 flex-1 rounded-full", i < step ? "bg-primary" : "bg-muted")} />
              )}
            </div>
          ))}
        </div>

        <div className="rounded-3xl border bg-card p-8 shadow-soft">
          <div className="mb-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Genie pose="mid" className="h-16 w-16 shrink-0" />
              <div>
                <h1 className="text-2xl font-semibold">
                  {isAr
                    ? [
                        "أين تدرس؟",
                        "ما هي كليتك؟",
                        "ما هو تخصصك؟",
                        "اختر أو أضف موادك",
                      ][step]
                    : [
                        "Where do you study?",
                        "Which college or faculty?",
                        "What is your major?",
                        "Pick or add your courses",
                      ][step]}
                </h1>
                {step < 3 && (
                  <p className="text-xs text-amber-600 dark:text-amber-400 font-medium flex items-center gap-1.5 mt-1">
                    <Lock className="h-3 w-3 shrink-0" />
                    {isAr
                      ? "الاختيارات دائمة ولا يمكن تعديلها بعد التسجيل."
                      : "Selections are permanent and cannot be modified after registration."}
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setLang(isAr ? "en" : "ar")}
                className="text-xs font-semibold rounded-xl h-8 px-2.5 gap-1"
              >
                <Globe className="h-3.5 w-3.5" />
                {isAr ? "English" : "العربية"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleSkip}
                className="text-xs font-semibold text-muted-foreground hover:text-foreground rounded-xl shrink-0 h-8 px-3"
              >
                {isAr ? "تخطي" : "Skip"}
                <ArrowRight className="h-3 w-3 ml-1" />
              </Button>
            </div>
          </div>

          {step === 0 && (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-muted-foreground">
                {isAr
                  ? "ابحث عن جامعتك الأردنية أو أضف جامعة جديدة لحفظها في قاعدة البيانات."
                  : "Search for your university or enter a new one to save it to our database."}
              </p>

              <div className="flex gap-2">
                <Input
                  value={customUni}
                  onChange={(e) => setCustomUni(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddCustomUni();
                    }
                  }}
                  placeholder={isAr ? "اكتب اسم جامعتك..." : "Type your university name..."}
                  className="h-11 rounded-xl"
                  disabled={savingUni}
                />
                <Button type="button" onClick={() => handleAddCustomUni()} variant="secondary" disabled={savingUni || !customUni.trim()}>
                  {savingUni ? <Loader2 className="h-4 w-4 animate-spin" /> : isAr ? "إضافة" : "Add to DB"}
                </Button>
              </div>

              <div className="relative">
                <Search className="absolute left-3 top-3 h-5 w-5 text-muted-foreground" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={isAr ? "ابحث في الجامعات..." : "Search existing universities..."}
                  className="h-11 rounded-xl pl-10"
                />
              </div>

              {q.trim() && !uniList.some((u) => u.name.toLowerCase() === q.trim().toLowerCase() || (u.nameAr && u.nameAr.toLowerCase() === q.trim().toLowerCase())) && (
                <button
                  type="button"
                  onClick={() => handleAddCustomUni(q)}
                  disabled={savingUni}
                  className="flex items-center gap-2 rounded-xl border border-dashed border-primary/60 bg-primary/5 p-3 text-sm font-semibold text-primary hover:bg-primary/10 transition w-full text-left"
                >
                  <Plus className="h-4 w-4" />
                  <span>{isAr ? `إضافة "${q.trim()}"` : `Add "${q.trim()}" to database`}</span>
                </button>
              )}

              {uniList.length > 0 && (
                <div>
                  <Label className="mb-2 block text-xs font-semibold text-muted-foreground">
                    {isAr ? "الجامعات المتوفرة:" : "Universities in database:"}
                  </Label>
                  <div className="flex max-h-72 flex-col gap-2 overflow-auto">
                    {uniList
                      .filter(
                        (u) =>
                          u.name.toLowerCase().includes(q.toLowerCase()) ||
                          (u.nameAr && u.nameAr.toLowerCase().includes(q.toLowerCase()))
                      )
                      .map((u) => {
                        const isSelected = selectedUni?.name.toLowerCase() === u.name.toLowerCase();
                        return (
                          <button
                            key={u.name}
                            type="button"
                            onClick={() => handleSelectUni(u)}
                            className={row(isSelected)}
                          >
                            <span>{uniLabel(u)}</span>
                            {isSelected && <Check className="h-5 w-5 text-primary" />}
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}

              {selectedUni && (
                <div className="rounded-xl bg-accent/60 p-3 text-sm font-semibold text-accent-foreground">
                  {isAr ? "الجامعة المختارة:" : "Selected university:"}{" "}
                  <span className="text-primary">{uniLabel(selectedUni)}</span>
                </div>
              )}
            </div>
          )}

          {step === 1 && (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-muted-foreground">
                {isAr
                  ? "اختر كليتك من قائمة كليات الجامعة المختارة."
                  : "Select your faculty, school, or college. You'll pick your specific major in the next step."}
              </p>

              <div className="flex gap-2">
                <Input
                  value={customCol}
                  onChange={(e) => setCustomCol(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddCustomCol();
                    }
                  }}
                  placeholder={isAr ? "اكتب اسم الكلية..." : "Type college or faculty name (e.g. College of Engineering)..."}
                  className="h-11 rounded-xl"
                  disabled={savingCol}
                />
                <Button type="button" onClick={() => handleAddCustomCol()} variant="secondary" disabled={savingCol || !customCol.trim()}>
                  {savingCol ? <Loader2 className="h-4 w-4 animate-spin" /> : isAr ? "إضافة" : "Add"}
                </Button>
              </div>

              {colList.length > 0 && (
                <div>
                  <Label className="mb-2 block text-xs font-semibold text-muted-foreground">
                    {isAr
                      ? `الكليات المتاحة في ${uniLabel(selectedUni)}:`
                      : `Available colleges at ${uniLabel(selectedUni) || "selected university"}:`}
                  </Label>
                  <div className="grid max-h-64 grid-cols-1 sm:grid-cols-2 gap-2.5 overflow-auto">
                    {colList.map((c) => {
                      const isSelected = selectedCol?.name === c.name;
                      return (
                        <button
                          key={c.name}
                          type="button"
                          onClick={() => handleSelectCol(c)}
                          className={row(isSelected)}
                        >
                          <span className="truncate">{colLabel(c)}</span>
                          {isSelected && <Check className="h-5 w-5 shrink-0 text-primary" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {selectedCol && (
                <div className="rounded-xl bg-accent/60 p-3 text-sm font-semibold text-accent-foreground">
                  {isAr ? "الكلية المختارة:" : "Selected college:"}{" "}
                  <span className="text-primary">{colLabel(selectedCol)}</span>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-muted-foreground">
                Pick your specific degree or major within your college (e.g. Computer Science, Software Engineering, Cybersecurity).
              </p>

              <div className="flex gap-2">
                <Input
                  value={customMajor}
                  onChange={(e) => {
                    setCustomMajor(e.target.value);
                    setSelectedMajor(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddCustomMajor();
                    }
                  }}
                  placeholder="Type your major (e.g. Software Engineering, Cybersecurity)..."
                  className="h-11 rounded-xl"
                />
                <Button type="button" onClick={handleAddCustomMajor} variant="secondary">
                  Select
                </Button>
              </div>

              <div>
                <Label className="mb-2 block text-xs font-semibold text-muted-foreground">
                  Or pick a common major:
                </Label>
                <div className="flex max-h-72 flex-wrap gap-2 overflow-auto pt-1">
                  {majorSuggestions.map((m) => {
                    const isChosen = selectedMajor.toLowerCase() === m.toLowerCase();
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => handlePickMajor(m)}
                        className={cn(
                          "rounded-xl border px-3.5 py-2 text-sm font-semibold transition hover:border-primary",
                          isChosen
                            ? "border-primary bg-primary text-primary-foreground shadow-soft"
                            : "bg-card text-card-foreground hover:bg-accent"
                        )}
                      >
                        <GraduationCap className="mr-1.5 inline h-4 w-4" />
                        {m}
                      </button>
                    );
                  })}
                </div>
              </div>

              {selectedMajor && (
                <div className="rounded-xl bg-accent/60 p-3 text-sm font-semibold text-accent-foreground">
                  Selected major: <span className="text-primary">{selectedMajor}</span>
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                Pick courses from your college catalog or type custom course names to add them.
              </p>

              <div className="flex gap-2">
                <Input
                  value={customCourse}
                  onChange={(e) => setCustomCourse(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomCourse();
                    }
                  }}
                  placeholder="Type a course name (e.g. Physics, Calculus, Algorithms)..."
                  className="h-11 rounded-xl"
                />
                <Button type="button" onClick={addCustomCourse} variant="secondary" className="shrink-0">
                  Add Course
                </Button>
              </div>

              {courseList.length > 0 ? (
                <div className="flex max-h-72 flex-col gap-2 overflow-auto">
                  {courseList.map((c) => {
                    const on = picked.includes(String(c.id));
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() =>
                          setPicked((p) =>
                            on ? p.filter((x) => x !== String(c.id)) : [...p, String(c.id)]
                          )
                        }
                        className={row(on)}
                      >
                        <span>
                          {c.code && String(c.code).trim().toUpperCase() !== "CUSTOM" && (
                            <span className="mr-2 text-xs text-muted-foreground">{c.code}</span>
                          )}
                          {c.name}
                        </span>
                        <StatusBadge status={c.status} />
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed py-8 text-center text-sm text-muted-foreground">
                  No courses in college catalog yet. Type course names above and click "Add Course".
                </div>
              )}

              {picked.length === 0 ? (
                <p className="text-xs text-muted-foreground font-medium">
                  💡 Course addition is optional. You can add courses now or skip and add them anytime from the Courses page.
                </p>
              ) : (
                <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                  ✓ {picked.length} course{picked.length > 1 ? "s" : ""} selected for your profile.
                </p>
              )}
            </div>
          )}

          <div className="mt-8 flex items-center justify-between">
            <Button variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>
              <ChevronLeft /> Back
            </Button>
            <Button
              variant="magic"
              disabled={isNextDisabled()}
              onClick={async () => {
                if (step === 0 && !selectedUni && customUni.trim()) {
                  await handleAddCustomUni(customUni);
                } else if (step === 1 && !selectedCol && customCol.trim()) {
                  await handleAddCustomCol(customCol);
                } else if (step === 2 && !selectedMajor && customMajor.trim()) {
                  setSelectedMajor(customMajor.trim());
                }

                if (step < steps.length - 1) {
                  setStep(step + 1);
                } else {
                  handleFinish();
                }
              }}
            >
              {step < steps.length - 1
                ? "Continue"
                : picked.length > 0
                ? "Finish & Go to Dashboard"
                : "Skip Courses & Finish"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
