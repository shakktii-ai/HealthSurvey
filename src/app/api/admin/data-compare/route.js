import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getCsvVsDbComparisonReport } from "@/services/dataCompareService";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAuth(["superadmin"]);
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: auth.error },
      { status: auth.status }
    );
  }

  try {
    const report = await getCsvVsDbComparisonReport();
    return NextResponse.json(report, { status: 200 });
  } catch (error) {
    console.error("CSV vs DB comparison error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Failed to compare CSV files against database",
      },
      { status: error.statusCode || 500 }
    );
  }
}
