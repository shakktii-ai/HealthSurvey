import { redirect } from "next/navigation";
import { requireAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminDataQualityPage() {
  const auth = await requireAuth(["superadmin"]);
  if (!auth.authenticated) {
    redirect("/login");
  }

  // Page hidden per navigation update; route redirects to Indicator Triangulation Review
  redirect("/admin/survey-responses/review");
}
