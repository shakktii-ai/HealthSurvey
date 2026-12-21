import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  getCodingReviewDetail,
  updateQuestionCoding,
  updateResponseQuestionAnswer,
  deleteEmptyQuestionFromResponse,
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

    if (
      body.action === "delete_empty_question" ||
      body.action === "delete_all_empty_questions"
    ) {
      const result = await deleteEmptyQuestionFromResponse(
        id,
        {
          questionCode: body.questionCode || "",
          deleteAllEmpty: body.action === "delete_all_empty_questions",
        },
        auth.user
      );
      return NextResponse.json(result, { status: 200 });
    }

    if (
      body.action === "update_answer" ||
      body.answerText !== undefined ||
      body.answerValue !== undefined
    ) {
      const result = await updateResponseQuestionAnswer(
        id,
        {
          questionCode: body.questionCode,
          answerText: body.answerText,
          answerNotes: body.answerNotes,
          answerValue: body.answerValue,
          reason: body.reason,
        },
        auth.user
      );
      return NextResponse.json(result, { status: 200 });
    }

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
