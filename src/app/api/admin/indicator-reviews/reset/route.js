import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { resetIndicatorOverride } from "@/services/indicatorReviewService";

export const dynamic = "force-dynamic";

export async function POST(request) {
  const auth = await requireAuth(["superadmin"]);
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: auth.error },
      { status: auth.status }
    );
  }

  try {
    const body = await request.json().catch(() => ({}));
    const result = await resetIndicatorOverride(
      {
        projectId: body.projectId || "",
        surveyRoundId: body.surveyRoundId || "",
        entityType: body.entityType || "family",
        entityId: body.entityId || "",
        familyId: body.familyId || "",
        indicatorCode: body.indicatorCode || "",
        reason: body.reason || "",
      },
      auth.user
    );

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error("Reset indicator override error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to reset indicator override" },
      { status: error.statusCode || 500 }
    );
  }
}
