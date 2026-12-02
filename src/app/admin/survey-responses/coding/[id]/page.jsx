import { redirect } from "next/navigation";
import { requireAuth } from "@/lib/auth";
import ResponseCodingDetail from "@/components/admin/ResponseCodingDetail";
import { Card, CardContent } from "@/components/ui/Card";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Interview Review | Superadmin | HealthSurvey Portal",
  description: "Review interview questions using the 3-dot change scale with instant save.",
};

export default async function AdminResponseCodingDetailPage({ params }) {
  const auth = await requireAuth(["superadmin"]);
  if (!auth.authenticated) {
    redirect("/login");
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

  const { id } = await params;

  return <ResponseCodingDetail responseId={id} />;
}
