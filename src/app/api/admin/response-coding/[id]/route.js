import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  getCodingReviewDetail,
  updateQuestionCoding,
} from "@/services/responseCodingService";

export const dynamic = "force-dynamic";

export async function GET(request, { params }) {
  const auth = await requireAuth(["superadmin"]);
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: auth.error },
      { status: auth.status }
    );
  }

  try {
    const { id } = await params;
    const { searchParams } = new URL(request.url);
    const revealSensitive = searchParams.get("revealSensitive") === "true";

    const result = await getCodingReviewDetail(id, { revealSensitive }, auth.user);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error("Get coding review detail error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load interview coding details" },
      { status: error.statusCode || 500 }
    );
  }
}

export async function PATCH(request, { params }) {
  const auth = await requireAuth(["superadmin"]);
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: auth.error },
      { status: auth.status }
    );
  }

  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));

    const result = await updateQuestionCoding(
      id,
      {
        questionCode: body.questionCode,
        classification: body.classification,
        starred: body.starred,
        notes: body.notes,
        sourceType: body.sourceType || "survey_response",
      },
      auth.user
    );

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error("Update question coding error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update coding" },
      { status: error.statusCode || 500 }
    );
  }
}
