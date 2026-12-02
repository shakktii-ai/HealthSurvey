import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { listCodingReviews } from "@/services/responseCodingService";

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
    const result = await listCodingReviews({
      projectId: searchParams.get("projectId") || "",
      surveyRoundId: searchParams.get("surveyRoundId") || "",
      facilityId: searchParams.get("facilityId") || "",
      category: searchParams.get("category") || "",
      codingStatus: searchParams.get("codingStatus") || "all",
      search: searchParams.get("search") || "",
      page: parseInt(searchParams.get("page"), 10) || 1,
      limit: parseInt(searchParams.get("limit"), 10) || 20,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error("List coding reviews error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load coding reviews" },
      { status: error.statusCode || 500 }
    );
  }
}
