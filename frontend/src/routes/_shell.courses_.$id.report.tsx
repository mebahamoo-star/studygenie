import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { BarChart2, ArrowLeft } from "lucide-react";
import { I18nextProvider, useTranslation } from "react-i18next";
import { CourseReportPage } from "@/features/post-exam/pages/CourseReportPage";
import { USE_POST_EXAM_MOCK_API } from "@/features/post-exam/api/postExamApi";
import postExamI18n from "@/features/post-exam/i18n";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/_shell/courses_/$id/report")({
  head: pageHead(
    "Study Report",
    "Post-exam study summary, schedule adherence, and topic breakdown."
  ),
  component: CourseReportRoute,
});

function ReportUnavailableState() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-6 text-center text-card-foreground shadow-soft sm:p-8">
      <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary">
        <BarChart2 className="h-6 w-6" aria-hidden="true" />
      </div>
      <h1 className="font-display text-xl font-bold text-foreground">
        {t("postExam.report.unavailableTitle")}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {t("postExam.report.unavailableBody")}
      </p>
      <Link
        to="/settings/$tab"
        params={{ tab: "study" }}
        className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:opacity-90"
      >
        <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
        {t("postExam.report.backToCourses")}
      </Link>
    </div>
  );
}

function CourseReportRoute() {
  const { id } = Route.useParams();
  const navigate = useNavigate();

  if (USE_POST_EXAM_MOCK_API) {
    return (
      <I18nextProvider i18n={postExamI18n}>
        <ReportUnavailableState />
      </I18nextProvider>
    );
  }

  return (
    <CourseReportPage
      enrollmentId={id}
      onBackToCourses={() =>
        navigate({ to: "/settings/$tab", params: { tab: "study" } })
      }
    />
  );
}
