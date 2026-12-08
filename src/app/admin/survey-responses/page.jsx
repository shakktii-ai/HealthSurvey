import { redirect } from "next/navigation";
import Link from "next/link";
import { requireAuth } from "@/lib/auth";
import SurveyResponsesManager from "@/components/admin/SurveyResponsesManager";
import { Card, CardContent } from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import { ClipboardIcon } from "@/components/common/Icons";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Survey Responses | Superadmin | HealthSurvey Portal",
  description: "Inspect submitted household and stakeholder responses, review revisions, and perform audited corrections.",
};

export default async function AdminSurveyResponsesPage() {
  const auth = await requireAuth(["superadmin"]);
  if (!auth.authenticated) {
    redirect("/login?callbackUrl=/admin/survey-responses");
  }

  if (!auth.authorized) {
    return (
      <div className="p-8 text-center max-w-md mx-auto">
        <Card className="border-rose-200 bg-rose-50/50">
          <CardContent className="space-y-3 py-6">
            <h3 className="text-lg font-bold text-rose-800">Access Denied</h3>
            <p className="text-xs text-rose-600">Requires Superadmin privileges.</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-emerald-950 p-6 text-white shadow-xl">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Badge variant="primary" size="sm">
                Survey Submissions
              </Badge>
              <span className="text-xs text-emerald-300">Phase 07 Active</span>
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-white">
              Survey Responses & Inspection
            </h2>
            <p className="text-xs text-slate-300">
              Review completed survey submissions, monitor question snapshot histories, and apply audited post-submission corrections.
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-400">
            <ClipboardIcon className="w-5 h-5" />
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="mt-5 pt-4 border-t border-white/10 flex flex-wrap items-center gap-2">
          <Link
            href="/admin/survey-responses"
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/25 text-emerald-100 border border-emerald-400/40"
          >
            All Submissions
          </Link>
          <Link
            href="/admin/survey-responses/coding"
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            Interview Reviews
          </Link>
          <Link
            href="/admin/survey-responses/review"
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            Verification Review
          </Link>
          <Link
            href="/admin/survey-responses/compare"
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            CSV vs DB Compare
          </Link>
        </div>
      </div>

      {/* Main Survey Responses Manager */}
      <SurveyResponsesManager />
    </div>
  );
}
