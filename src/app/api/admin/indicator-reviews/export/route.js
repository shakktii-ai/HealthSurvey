import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getIndicatorReviewMatrix } from "@/services/indicatorReviewService";
import { sanitizeCsvValue } from "@/services/donorAnalyticsService";
import { VERIFICATION_STATUS_LABELS } from "@/utils/triangulation";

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
    const viewMode = searchParams.get("viewMode") || "families";

    const result = await getIndicatorReviewMatrix(
      {
        viewMode,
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
        revealSensitive: false,
        page: 1,
        limit: 500,
      },
      auth.user
    );

    const projLabel = result.context?.project?.code || "";
    const roundLabel = result.context?.surveyRound?.name || "";

    let headers;
    const csvRows = [];

    if (viewMode === "doctors" || viewMode === "stakeholders") {
      headers = [
        "View Mode",
        "Project",
        "Survey Round",
        "Entity Code",
        "Name",
        "Role / Designation",
        "Facility",
        "Indicator Code",
        "Indicator Label",
        "Primary Classification",
        "Linked / Catchment Families",
        "Facility / ASHA Corroboration",
        "Automatic Status",
        "Final Status",
        "Reviewed",
        "Overridden",
        "Override Reason",
        "Reviewer Notes",
        "Reviewed By",
        "Reviewed At",
        "Overridden By",
        "Overridden At",
      ];
      csvRows.push(headers.map(sanitizeCsvValue).join(","));

      for (const group of result.items || []) {
        for (const row of group.rows || []) {
          const line = [
            viewMode,
            projLabel,
            roundLabel,
            group.code || "",
            group.title || "",
            group.subtitle || "",
            group.facility?.name || "",
            row.indicatorCode,
            row.indicatorLabel,
            row.primarySource?.label || "",
            row.secondarySource?.label || "",
            row.tertiarySource?.label || "",
            VERIFICATION_STATUS_LABELS[row.automaticStatus] || row.automaticStatus,
            VERIFICATION_STATUS_LABELS[row.finalStatus] || row.finalStatus,
            row.isReviewed ? "Yes" : "No",
            row.isOverridden ? "Yes" : "No",
            row.overrideReason || "",
            row.reviewerNotes || "",
            row.reviewedBy?.name || "",
            row.reviewedAt ? new Date(row.reviewedAt).toISOString() : "",
            row.overriddenBy?.name || "",
            row.overriddenAt ? new Date(row.overriddenAt).toISOString() : "",
          ];
          csvRows.push(line.map(sanitizeCsvValue).join(","));
        }
      }
    } else {
      headers = [
        "Project",
        "Survey Round",
        "Family Code",
        "Facility",
        "Village",
        "ASHA",
        "Indicator Code",
        "Indicator Label",
        "Family Classification",
        "ASHA Classification",
        "Facility Combined Classification",
        "Facility Staff Count",
        "Automatic Status",
        "Final Status",
        "Reviewed",
        "Overridden",
        "Override Reason",
        "Reviewer Notes",
        "Reviewed By",
        "Reviewed At",
        "Overridden By",
        "Overridden At",
      ];
      csvRows.push(headers.map(sanitizeCsvValue).join(","));

      for (const fam of result.items || []) {
        for (const row of fam.rows || []) {
          const line = [
            projLabel,
            roundLabel,
            fam.familyCode,
            fam.facility?.name || "",
            fam.village?.name || "",
            fam.asha?.name || "",
            row.indicatorCode,
            row.indicatorLabel,
            row.family?.label || "",
            row.asha?.label || "",
            row.facility?.label || "",
            row.facility?.staffCount || 0,
            VERIFICATION_STATUS_LABELS[row.automaticStatus] || row.automaticStatus,
            VERIFICATION_STATUS_LABELS[row.finalStatus] || row.finalStatus,
            row.isReviewed ? "Yes" : "No",
            row.isOverridden ? "Yes" : "No",
            row.overrideReason || "",
            row.reviewerNotes || "",
            row.reviewedBy?.name || "",
            row.reviewedAt ? new Date(row.reviewedAt).toISOString() : "",
            row.overriddenBy?.name || "",
            row.overriddenAt ? new Date(row.overriddenAt).toISOString() : "",
          ];
          csvRows.push(line.map(sanitizeCsvValue).join(","));
        }
      }
    }

    const csvContent = csvRows.join("\r\n");
    const roundCode = result.context?.surveyRound?.code || "round";
    const filename = `indicator-review-${viewMode}-${roundCode}.csv`;

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    console.error("Export indicator reviews error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to export indicator reviews" },
      { status: error.statusCode || 500 }
    );
  }
}
