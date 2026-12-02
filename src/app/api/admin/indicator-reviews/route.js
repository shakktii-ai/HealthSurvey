import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  getIndicatorReviewMatrix,
  saveIndicatorOverride,
} from "@/services/indicatorReviewService";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const auth = await requireAuth(["superadmin"]);
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: auth.error },
      { status: auth.status }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const result = await getIndicatorReviewMatrix(
      {
        viewMode: searchParams.get("viewMode") || "families",
        projectId: searchParams.get("projectId") || "",
        surveyRoundId: searchParams.get("surveyRoundId") || "",
        facilityId: searchParams.get("facilityId") || "",
        villageId: searchParams.get("villageId") || "",
        familyId: searchParams.get("familyId") || "",
        category: searchParams.get("category") || "",
        finalStatus: searchParams.get("finalStatus") || "",
        overrideFilter: searchParams.get("overrideFilter") || "all",
        indicatorScope: searchParams.get("indicatorScope") || "core",
        search: searchParams.get("search") || "",
        revealSensitive: searchParams.get("revealSensitive") === "true",
        page: parseInt(searchParams.get("page"), 10) || 1,
        limit: parseInt(searchParams.get("limit"), 10) || 10,
      },
      auth.user
    );

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error("Get indicator review matrix error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load indicator review matrix" },
      { status: error.statusCode || 500 }
    );
  }
}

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
    const result = await saveIndicatorOverride(
      {
        projectId: body.projectId || "",
        surveyRoundId: body.surveyRoundId || "",
        entityType: body.entityType || "family",
        entityId: body.entityId || "",
        familyId: body.familyId || "",
        indicatorCode: body.indicatorCode || "",
        finalStatus: body.finalStatus || "",
        reason: body.reason || "",
        notes: body.notes || "",
      },
      auth.user
    );

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error("Save indicator override error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to save indicator override" },
      { status: error.statusCode || 500 }
    );
  }
}
