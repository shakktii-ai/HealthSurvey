"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import {
  SearchIcon,
  FilterIcon,
  CheckCircleIcon,
  AlertCircleIcon,
  ShieldCheckIcon,
  EyeIcon,
  EyeOffIcon,
  ClockIcon,
  ArrowRightIcon,
  BuildingIcon,
  UsersIcon,
  StethoscopeIcon,
  HomeIcon,
} from "@/components/common/Icons";
import {
  VERIFICATION_STATUS_OPTIONS,
  VERIFICATION_STATUS_LABELS,
} from "@/utils/triangulation";

function ClassificationPill({ classification, label, extraText = "" }) {
  const styles = {
    clear_change: "bg-emerald-600 text-white",
    mixed: "bg-amber-500 text-white",
    no_change: "bg-stone-400 text-white",
    not_applicable: "bg-slate-200 text-slate-700",
    unclassified: "bg-indigo-100 text-indigo-800 border border-indigo-200",
    missing: "bg-slate-100 text-slate-500 border border-slate-200",
  };

  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      <span
        className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold tracking-tight whitespace-nowrap ${
          styles[classification] || styles.missing
        }`}
      >
        {label || "Missing"}
      </span>
      {extraText ? (
        <span className="text-[11px] text-slate-500 font-medium whitespace-nowrap">
          {extraText}
        </span>
      ) : null}
    </span>
  );
}

function VerificationPill({ status, overridden = false, reviewed = false }) {
  const styles = {
    verified: "bg-emerald-700 text-white",
    partially_verified: "bg-emerald-500/85 text-white",
    reported_only: "bg-sky-600 text-white",
    conflicting: "bg-rose-600 text-white",
    missing_insufficient: "bg-stone-300 text-stone-800",
  };

  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      <span
        className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold tracking-tight whitespace-nowrap ${
          styles[status] || styles.missing_insufficient
        }`}
      >
        {VERIFICATION_STATUS_LABELS[status] || status}
      </span>
      {overridden ? (
        <span className="text-[11px] font-semibold text-emerald-700 whitespace-nowrap">
          overridden
        </span>
      ) : reviewed ? (
        <span className="text-[11px] font-semibold text-teal-700 whitespace-nowrap">
          reviewed
        </span>
      ) : null}
    </span>
  );
}

export default function IndicatorReviewManager({ initialFamilyId = "" }) {
  const [viewMode, setViewMode] = useState("families"); // "families" | "doctors" | "stakeholders"

  const [filters, setFilters] = useState({
    projectId: "",
    surveyRoundId: "",
    facilityId: "",
    villageId: "",
    familyId: initialFamilyId || "",
    category: "",
    finalStatus: "",
    overrideFilter: "all",
    indicatorScope: "core",
    search: "",
  });

  const [revealSensitive, setRevealSensitive] = useState(false);
  const [page, setPage] = useState(1);

  const [data, setData] = useState({
    context: {
      project: null,
      surveyRound: null,
      projects: [],
      rounds: [],
      facilities: [],
      villages: [],
      indicatorCounts: { coded: 0, total: 0 },
      tabCounts: { families: 0, doctors: 0, stakeholders: 0 },
    },
    summary: {
      totalEntities: 0,
      totalFamilies: 0,
      totalRows: 0,
      reviewedCount: 0,
      pendingReviewCount: 0,
      overriddenCount: 0,
      statusCounts: {
        verified: 0,
        partially_verified: 0,
        reported_only: 0,
        conflicting: 0,
        missing_insufficient: 0,
      },
    },
    items: [],
    pagination: { total: 0, page: 1, limit: 10, totalPages: 1 },
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Expanded row key: `${entityType}:${entityId}:${indicatorCode}`
  const [expandedRowKey, setExpandedRowKey] = useState("");

  // Review / Override Modal State
  const [overrideTarget, setOverrideTarget] = useState(null); // { group, row }
  const [modalFinalStatus, setModalFinalStatus] = useState("verified");
  const [modalReason, setModalReason] = useState("");
  const [modalNotes, setModalNotes] = useState("");
  const [modalShowEvidence, setModalShowEvidence] = useState(true);
  const [submittingOverride, setSubmittingOverride] = useState(false);
  const [modalError, setModalError] = useState("");

  const buildMatrixParams = useCallback(() => {
    const q = new URLSearchParams();
    q.set("viewMode", viewMode);
    if (filters.projectId) q.set("projectId", filters.projectId);
    if (filters.surveyRoundId) q.set("surveyRoundId", filters.surveyRoundId);
    if (filters.facilityId) q.set("facilityId", filters.facilityId);
    if (filters.villageId && viewMode === "families") q.set("villageId", filters.villageId);
    if (filters.familyId && viewMode === "families") q.set("familyId", filters.familyId);
    if (filters.category && viewMode === "stakeholders") q.set("category", filters.category);
    if (filters.finalStatus) q.set("finalStatus", filters.finalStatus);
    if (filters.overrideFilter && filters.overrideFilter !== "all") {
      q.set("overrideFilter", filters.overrideFilter);
    }
    q.set("indicatorScope", filters.indicatorScope);
    if (filters.search.trim()) q.set("search", filters.search.trim());
    if (revealSensitive) q.set("revealSensitive", "true");
    q.set("page", String(page));
    q.set("limit", "10");
    return q;
  }, [viewMode, filters, revealSensitive, page]);

  const fetchMatrix = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const q = buildMatrixParams();
      const res = await fetch(`/api/admin/indicator-reviews?${q.toString()}`);
      const json = await res.json();

      if (res.ok && json.success) {
        setData(json);
      } else {
        setError(json.error || "Failed to load indicator triangulation matrix.");
      }
    } catch (err) {
      console.error("Fetch matrix error:", err);
      setError("Network error while loading indicator review matrix.");
    } finally {
      setLoading(false);
    }
  }, [buildMatrixParams]);

  useEffect(() => {
    let active = true;
    const q = buildMatrixParams();

    fetch(`/api/admin/indicator-reviews?${q.toString()}`)
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (!active) return;
        if (ok && json.success) {
          setData(json);
          setError("");
        } else {
          setError(json.error || "Failed to load indicator triangulation matrix.");
        }
      })
      .catch((err) => {
        if (!active) return;
        console.error("Fetch matrix error:", err);
        setError("Network error while loading indicator review matrix.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [buildMatrixParams]);

  const switchViewMode = (mode) => {
    if (mode === viewMode) return;
    setLoading(true);
    setData((prev) => ({ ...prev, viewMode: mode, items: [] }));
    setViewMode(mode);
    setPage(1);
    setExpandedRowKey("");
  };

  const updateFilter = (key, value) => {
    setLoading(true);
    setPage(1);
    setFilters((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "projectId") {
        next.surveyRoundId = "";
        next.facilityId = "";
        next.villageId = "";
        next.familyId = "";
      }
      return next;
    });
  };

  const handleTogglePii = () => {
    if (revealSensitive) {
      setRevealSensitive(false);
    } else if (
      confirm(
        "Revealing unmasked personal names will be recorded in the administrative audit trail. Continue?"
      )
    ) {
      setRevealSensitive(true);
    }
  };

  const handleExportCsv = () => {
    const q = buildMatrixParams();
    if (!filters.projectId && data.context?.project?.id) {
      q.set("projectId", data.context.project.id);
    }
    if (!filters.surveyRoundId && data.context?.surveyRound?.id) {
      q.set("surveyRoundId", data.context.surveyRound.id);
    }

    const link = document.createElement("a");
    link.href = `/api/admin/indicator-reviews/export?${q.toString()}`;
    link.download = "";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const openOverrideModal = (group, row) => {
    setOverrideTarget({ group, row });
    setModalFinalStatus(row.finalStatus || row.automaticStatus);
    setModalReason(row.overrideReason || "");
    setModalNotes(row.reviewerNotes || "");
    setModalError("");
    setModalShowEvidence(true);
  };

  const closeOverrideModal = () => {
    if (submittingOverride) return;
    setOverrideTarget(null);
    setModalError("");
  };

  const isConfirmingFirstReview =
    overrideTarget &&
    !overrideTarget.row.isReviewed &&
    modalFinalStatus === overrideTarget.row.automaticStatus;

  const handleSaveOverride = async (e) => {
    e.preventDefault();
    if (!overrideTarget) return;

    const cleanReason = modalReason.trim();
    if (!isConfirmingFirstReview && cleanReason.length < 3) {
      setModalError("Please provide a reason (at least 3 characters) for this override.");
      return;
    }

    setSubmittingOverride(true);
    setModalError("");
    setSuccessMsg("");

    const { group, row } = overrideTarget;
    const entityType = group.entityType || "family";
    const entityId = group.entityId || group.familyId;
    const entityCode = group.code || group.familyCode;

    try {
      const res = await fetch("/api/admin/indicator-reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: data.context?.project?.id,
          surveyRoundId: data.context?.surveyRound?.id,
          entityType,
          entityId,
          indicatorCode: row.indicatorCode,
          finalStatus: modalFinalStatus,
          reason: cleanReason,
          notes: modalNotes.trim(),
        }),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        const verb = json.action === "review" ? "Submitted review" : "Saved override";
        setSuccessMsg(
          `${verb} for ${entityCode} · ${row.indicatorCode} → ${VERIFICATION_STATUS_LABELS[modalFinalStatus]}.`
        );
        setOverrideTarget(null);
        await fetchMatrix();
      } else {
        setModalError(json.error || "Failed to save review.");
      }
    } catch (err) {
      console.error("Save override error:", err);
      setModalError("Network error while saving review.");
    } finally {
      setSubmittingOverride(false);
    }
  };

  const handleResetOverride = async () => {
    if (!overrideTarget) return;
    setSubmittingOverride(true);
    setModalError("");
    setSuccessMsg("");

    const { group, row } = overrideTarget;
    const entityType = group.entityType || "family";
    const entityId = group.entityId || group.familyId;
    const entityCode = group.code || group.familyCode;

    try {
      const res = await fetch("/api/admin/indicator-reviews/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: data.context?.project?.id,
          surveyRoundId: data.context?.surveyRound?.id,
          entityType,
          entityId,
          indicatorCode: row.indicatorCode,
          reason: modalReason.trim() || "Reverted to automatic triangulation status",
        }),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        setSuccessMsg(
          `Reverted ${entityCode} · ${row.indicatorCode} back to automatic status.`
        );
        setOverrideTarget(null);
        await fetchMatrix();
      } else {
        setModalError(json.error || "Failed to reset override.");
      }
    } catch (err) {
      console.error("Reset override error:", err);
      setModalError("Network error while resetting override.");
    } finally {
      setSubmittingOverride(false);
    }
  };

  const { context, summary, items, pagination } = data;
  const tabCounts = context.tabCounts || { families: 0, doctors: 0, stakeholders: 0 };

  const reviewTabs = [
    {
      key: "families",
      label: "Families (Triangulation)",
      count: tabCounts.families ?? 0,
      icon: HomeIcon,
    },
    {
      key: "doctors",
      label: "Doctors",
      count: tabCounts.doctors ?? 0,
      icon: StethoscopeIcon,
    },
    {
      key: "stakeholders",
      label: "ASHAs, Facility & Others",
      count: tabCounts.stakeholders ?? 0,
      icon: UsersIcon,
    },
  ];

  const kpiCards = [
    {
      key: "",
      label: "Total Indicators",
      count: summary.totalRows,
      sub: `${summary.reviewedCount || 0} reviewed · ${summary.pendingReviewCount || 0} pending`,
      tone: "border-slate-200 bg-white text-slate-900",
    },
    {
      key: "verified",
      label: "Verified",
      count: summary.statusCounts?.verified || 0,
      sub: "Full 3-way match",
      tone: "border-emerald-200 bg-emerald-50/50 text-emerald-900",
    },
    {
      key: "partially_verified",
      label: "Partially Verified",
      count: summary.statusCounts?.partially_verified || 0,
      sub: "Mixed / partial",
      tone: "border-teal-200 bg-teal-50/50 text-teal-900",
    },
    {
      key: "reported_only",
      label: "Reported Only",
      count: summary.statusCounts?.reported_only || 0,
      sub: "Single source only",
      tone: "border-sky-200 bg-sky-50/50 text-sky-900",
    },
    {
      key: "conflicting",
      label: "Conflicting",
      count: summary.statusCounts?.conflicting || 0,
      sub: "Needs review",
      tone: "border-rose-200 bg-rose-50/50 text-rose-900",
    },
    {
      key: "missing_insufficient",
      label: "Missing / Insuff.",
      count: summary.statusCounts?.missing_insufficient || 0,
      sub: `${summary.overriddenCount || 0} overridden`,
      tone: "border-stone-200 bg-stone-50/70 text-stone-800",
    },
  ];

  const activeProjectId = filters.projectId || context.project?.id || "";
  const activeRoundId = filters.surveyRoundId || context.surveyRound?.id || "";

  const modalEntityCode =
    overrideTarget?.group.code || overrideTarget?.group.familyCode || "";

  return (
    <div className="space-y-5">
      {/* Respondent Group Switcher: Families | Doctors | ASHAs, Facility & Others */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-2 rounded-2xl border border-slate-200 shadow-2xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {reviewTabs.map((tab) => {
            const Icon = tab.icon;
            const active = viewMode === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => switchViewMode(tab.key)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? "bg-emerald-700 text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? "text-emerald-200" : "text-slate-400"}`} />
                <span>{tab.label}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                    active
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="text-[11px] text-slate-500 px-2">
          {viewMode === "families"
            ? "Family + ASHA + Facility + Linked Doctor triangulation"
            : viewMode === "doctors"
            ? "Doctor interviews corroborated against linked families & PHC peers"
            : "Individual ASHA, Facility Staff, Govt Official & Light-Touch reviews"}
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {kpiCards.map((kpi) => {
          const isSelected = filters.finalStatus === kpi.key && kpi.key !== "";
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={() => {
                if (kpi.key === "") {
                  updateFilter("finalStatus", "");
                } else {
                  updateFilter("finalStatus", isSelected ? "" : kpi.key);
                }
              }}
              className={`text-left rounded-xl border p-3.5 transition-all shadow-2xs hover:shadow-sm cursor-pointer ${
                kpi.tone
              } ${isSelected ? "ring-2 ring-emerald-600 border-emerald-500" : ""}`}
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider opacity-75">
                {kpi.label}
              </div>
              <div className="text-2xl font-bold mt-1">{kpi.count}</div>
              <div className="text-[11px] opacity-70 mt-0.5">{kpi.sub}</div>
            </button>
          );
        })}
      </div>

      {/* Filters & Controls Card */}
      <Card className="border-slate-200 shadow-xs">
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-100">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <FilterIcon className="w-4 h-4 text-emerald-600" />
              <span>Triangulation Filters & Review Scope</span>
              {filters.familyId && viewMode === "families" && (
                <button
                  type="button"
                  onClick={() => updateFilter("familyId", "")}
                  className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-semibold hover:bg-emerald-200"
                >
                  Filtered to single family ×
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => updateFilter("indicatorScope", "core")}
                  className={`px-3 py-1 rounded-lg font-semibold transition-colors ${
                    filters.indicatorScope === "core"
                      ? "bg-white text-emerald-800 shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Core Coded ({context.indicatorCounts?.coded ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => updateFilter("indicatorScope", "all")}
                  className={`px-3 py-1 rounded-lg font-semibold transition-colors ${
                    filters.indicatorScope === "all"
                      ? "bg-white text-emerald-800 shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  All Indicators ({context.indicatorCounts?.total ?? 0})
                </button>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={handleTogglePii}
                className={`text-xs rounded-xl ${
                  revealSensitive
                    ? "border-amber-300 bg-amber-50 text-amber-800"
                    : "border-slate-200 text-slate-700"
                }`}
              >
                {revealSensitive ? (
                  <EyeOffIcon className="w-3.5 h-3.5 mr-1.5" />
                ) : (
                  <EyeIcon className="w-3.5 h-3.5 mr-1.5" />
                )}
                {revealSensitive ? "Hide PII" : "Reveal PII (Audited)"}
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                disabled={loading || items.length === 0}
                className="text-xs rounded-xl border-emerald-200 text-emerald-800 hover:bg-emerald-50"
              >
                Export CSV
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
            {/* Project */}
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Project
              </label>
              <select
                value={activeProjectId}
                onChange={(e) => updateFilter("projectId", e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 focus:outline-emerald-500"
              >
                {(context.projects || []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.code})
                  </option>
                ))}
              </select>
            </div>

            {/* Survey Round */}
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Survey Round
              </label>
              <select
                value={activeRoundId}
                onChange={(e) => updateFilter("surveyRoundId", e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 focus:outline-emerald-500"
              >
                {(context.rounds || []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.code})
                  </option>
                ))}
              </select>
            </div>

            {/* Facility / PHC */}
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Facility / PHC
              </label>
              <select
                value={filters.facilityId}
                onChange={(e) => updateFilter("facilityId", e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 focus:outline-emerald-500"
              >
                <option value="">All Facilities</option>
                {(context.facilities || []).map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Contextual 4th filter: Village (Families) OR Category (Stakeholders) */}
            {viewMode === "stakeholders" ? (
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Stakeholder Category
                </label>
                <select
                  value={filters.category}
                  onChange={(e) => updateFilter("category", e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 focus:outline-emerald-500"
                >
                  <option value="">All Categories</option>
                  <option value="asha">ASHA</option>
                  <option value="facility_staff">Facility Staff</option>
                  <option value="govt_official">Government Official</option>
                  <option value="light_touch">Light-Touch Phone Call</option>
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Village
                </label>
                <select
                  value={filters.villageId}
                  onChange={(e) => updateFilter("villageId", e.target.value)}
                  disabled={viewMode !== "families"}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 focus:outline-emerald-500 disabled:bg-slate-50 disabled:text-slate-400"
                >
                  <option value="">All Villages</option>
                  {(context.villages || []).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Review Filter */}
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Review Filter
              </label>
              <select
                value={filters.overrideFilter}
                onChange={(e) => updateFilter("overrideFilter", e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 focus:outline-emerald-500"
              >
                <option value="all">All Rows</option>
                <option value="pending_review">Pending Review</option>
                <option value="reviewed">Already Reviewed</option>
                <option value="needs_attention">Needs Attention (Conflicting / Reported / Missing)</option>
                <option value="overridden">Manually Overridden Only</option>
                <option value="not_overridden">Automatic Only (Not Overridden)</option>
              </select>
            </div>

            {/* Search */}
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Search
              </label>
              <div className="relative">
                <SearchIcon className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  placeholder={
                    viewMode === "doctors"
                      ? "Doctor name, code, PHC..."
                      : viewMode === "stakeholders"
                      ? "Name, response code, role..."
                      : "Family, village, ASHA..."
                  }
                  value={filters.search}
                  onChange={(e) => updateFilter("search", e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white pl-8 pr-2.5 py-2 text-xs text-slate-800 focus:outline-emerald-500"
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Banners */}
      {error && (
        <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircleIcon className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError("")}
            className="text-rose-500 hover:text-rose-700 font-bold"
          >
            ×
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircleIcon className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg("")}
            className="text-emerald-500 hover:text-emerald-700 font-bold"
          >
            ×
          </button>
        </div>
      )}

      {/* Main Content */}
      {(loading && items.length === 0) || (data.viewMode && data.viewMode !== viewMode) ? (
        <Card className="border-slate-200">
          <CardContent className="p-12 text-center text-xs text-slate-500">
            Computing triangulation & review matrix...
          </CardContent>
        </Card>
      ) : items.length === 0 ? (
        <Card className="border-slate-200">
          <CardContent className="p-12 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700">
              No matching records found for this view
            </p>
            <p className="text-xs text-slate-500">
              Try switching tabs, clearing active status/facility filters, or changing survey rounds.
            </p>
          </CardContent>
        </Card>
      ) : viewMode === "families" ? (
        <div className="space-y-4">
          {items.map((fam) => (
            <Card
              key={fam.familyId}
              className="border-slate-200/90 shadow-xs overflow-hidden hover:shadow-sm"
            >
              <div className="px-5 py-3.5 bg-white border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                    {fam.familyCode}
                  </span>
                  <span className="font-semibold text-slate-800">
                    {fam.facility?.name || "Unassigned Facility"}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="uppercase tracking-wide text-xs font-semibold text-slate-600">
                    {fam.village?.name || "Unknown Village"}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="text-xs font-medium text-slate-600">
                    {fam.asha ? `ASHA ${fam.asha.name}` : "No ASHA Linked"}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="text-slate-500">
                    Head: <strong className="text-slate-800">{fam.householdHeadName}</strong>
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full font-semibold border ${
                      fam.hasFamilyResponse
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : "bg-slate-50 text-slate-500 border-slate-200"
                    }`}
                  >
                    Family {fam.hasFamilyResponse ? "✓" : "—"}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full font-semibold border ${
                      fam.hasAshaResponse
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : "bg-slate-50 text-slate-500 border-slate-200"
                    }`}
                  >
                    ASHA {fam.hasAshaResponse ? "✓" : "—"}
                  </span>
                  <span className="px-2 py-0.5 rounded-full font-semibold bg-slate-50 text-slate-700 border border-slate-200">
                    Facility: {fam.facilityStaffCount} staff
                  </span>
                  {fam.hasDoctorContext && (
                    <span className="px-2 py-0.5 rounded-full font-semibold bg-teal-50 text-teal-800 border border-teal-200">
                      Doctor ({fam.doctorCount}) ✓
                    </span>
                  )}
                  {fam.hasLightTouch && (
                    <span className="px-2 py-0.5 rounded-full font-semibold bg-sky-50 text-sky-800 border border-sky-200">
                      Light-Touch ✓
                    </span>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-emerald-50/40 border-b border-slate-200/80 text-slate-500 font-semibold uppercase text-[10px] tracking-wider">
                      <th className="py-2.5 px-5 w-[24%]">Indicator</th>
                      <th className="py-2.5 px-3 w-[12%]">Family</th>
                      <th className="py-2.5 px-3 w-[12%]">ASHA</th>
                      <th className="py-2.5 px-3 w-[17%]">Facility (Combined)</th>
                      <th className="py-2.5 px-3 w-[13%]">Automatic</th>
                      <th className="py-2.5 px-3 w-[14%]">Final</th>
                      <th className="py-2.5 px-5 text-right w-[8%]">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {fam.rows.map((row) => {
                      const rowKey = `family:${fam.familyId}:${row.indicatorCode}`;
                      return (
                        <FamilyRow
                          key={rowKey}
                          fam={fam}
                          row={row}
                          isExpanded={expandedRowKey === rowKey}
                          onToggleExpand={() =>
                            setExpandedRowKey(expandedRowKey === rowKey ? "" : rowKey)
                          }
                          onOpenOverride={() => openOverrideModal(fam, row)}
                        />
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        /* DOCTORS OR OTHER STAKEHOLDERS VIEW */
        <div className="space-y-4">
          {items.map((group) => (
            <Card
              key={`${group.entityType}:${group.entityId}`}
              className="border-slate-200/90 shadow-xs overflow-hidden hover:shadow-sm"
            >
              <div className="px-5 py-3.5 bg-white border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200">
                    {group.code}
                  </span>
                  <span className="font-bold text-slate-900">{group.title}</span>
                  <span className="text-slate-300">·</span>
                  <span className="text-xs font-semibold text-slate-600 capitalize">
                    {group.subtitle}
                  </span>
                  {group.facility?.name && (
                    <>
                      <span className="text-slate-300">·</span>
                      <span className="text-xs font-medium text-slate-600">
                        {group.facility.name}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  {group.entityType === "doctor_interview" && (
                    <>
                      <span className="px-2 py-0.5 rounded-full font-semibold bg-slate-50 text-slate-700 border border-slate-200">
                        Status: {group.interviewStatus}
                      </span>
                      <span className="px-2 py-0.5 rounded-full font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {group.linkedFamiliesCount} Linked Families
                      </span>
                      {group.familyAssessmentsCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full font-semibold bg-teal-50 text-teal-800 border border-teal-200">
                          {group.familyAssessmentsCount} Clinical Assessments
                        </span>
                      )}
                    </>
                  )}
                  {group.responseId && (
                    <Link
                      href={`/admin/survey-responses/${group.responseId}`}
                      className="text-emerald-700 font-semibold hover:underline inline-flex items-center gap-1"
                    >
                      <span>Inspect {group.responseCode}</span>
                      <ArrowRightIcon className="w-3 h-3" />
                    </Link>
                  )}
                </div>
              </div>

              {group.generalNotes && (
                <div className="px-5 py-2 bg-slate-50/70 border-b border-slate-100 text-[11px] text-slate-600">
                  <strong className="text-slate-700">Interview Notes:</strong> {group.generalNotes}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-emerald-50/40 border-b border-slate-200/80 text-slate-500 font-semibold uppercase text-[10px] tracking-wider">
                      <th className="py-2.5 px-5 w-[24%]">Indicator</th>
                      <th className="py-2.5 px-3 w-[12%]">
                        {group.entityType === "doctor_interview" ? "Doctor" : "Respondent"}
                      </th>
                      <th className="py-2.5 px-3 w-[14%]">Linked Families</th>
                      <th className="py-2.5 px-3 w-[15%]">Facility / ASHA</th>
                      <th className="py-2.5 px-3 w-[13%]">Automatic</th>
                      <th className="py-2.5 px-3 w-[14%]">Final</th>
                      <th className="py-2.5 px-5 text-right w-[8%]">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {group.rows.map((row) => {
                      const rowKey = `${group.entityType}:${group.entityId}:${row.indicatorCode}`;
                      return (
                        <EntityRow
                          key={rowKey}
                          row={row}
                          isExpanded={expandedRowKey === rowKey}
                          onToggleExpand={() =>
                            setExpandedRowKey(expandedRowKey === rowKey ? "" : rowKey)
                          }
                          onOpenOverride={() => openOverrideModal(group, row)}
                        />
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between px-4 py-3 bg-white rounded-2xl border border-slate-200 text-xs text-slate-600 shadow-2xs">
          <div>
            Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} records)
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={pagination.page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="text-xs rounded-xl"
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={pagination.page >= pagination.totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
              className="text-xs rounded-xl"
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {/* Review / Override Modal */}
      <Modal
        isOpen={Boolean(overrideTarget)}
        onClose={closeOverrideModal}
        size="lg"
        title={
          overrideTarget
            ? `${overrideTarget.row.isReviewed ? "Override" : "Review"} · ${modalEntityCode} · ${overrideTarget.row.indicatorCode} · ${
                context.surveyRound?.name || context.surveyRound?.code || "Round"
              }`
            : "Review Indicator Status"
        }
      >
        {overrideTarget && (
          <form onSubmit={handleSaveOverride} className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-slate-600 font-medium">Automatic status:</span>
                <VerificationPill status={overrideTarget.row.automaticStatus} />
              </div>
              <span className="text-[11px] text-slate-500 font-medium">
                {overrideTarget.row.indicatorCode} · {overrideTarget.row.indicatorLabel}
              </span>
            </div>

            {/* Inline Evidence Summary */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 overflow-hidden">
              <button
                type="button"
                onClick={() => setModalShowEvidence((v) => !v)}
                className="w-full px-3.5 py-2 flex items-center justify-between text-[11px] font-bold text-slate-700 hover:bg-slate-100/70 transition-colors"
              >
                <span>Triangulation Evidence Summary</span>
                <span className="text-emerald-700">
                  {modalShowEvidence ? "Hide" : "Show"}
                </span>
              </button>

              {modalShowEvidence && (
                <div className="px-3.5 pb-3 pt-1 space-y-2 border-t border-slate-200/70 text-[11px]">
                  {overrideTarget.row.family ? (
                    <>
                      <div className="bg-white rounded-lg p-2.5 border border-slate-200/80">
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-bold text-slate-700">
                            Family ({overrideTarget.row.family.questionCode})
                          </span>
                          <ClassificationPill
                            classification={overrideTarget.row.family.classification}
                            label={overrideTarget.row.family.label}
                          />
                        </div>
                        <p className="text-slate-600 leading-relaxed">
                          {overrideTarget.row.family.narrative || "No narrative recorded."}
                        </p>
                      </div>

                      <div className="bg-white rounded-lg p-2.5 border border-slate-200/80">
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-bold text-slate-700">
                            ASHA ({overrideTarget.row.asha.ashaName || "Unlinked"})
                          </span>
                          <ClassificationPill
                            classification={overrideTarget.row.asha.classification}
                            label={overrideTarget.row.asha.label}
                          />
                        </div>
                        <p className="text-slate-600 leading-relaxed">
                          {overrideTarget.row.asha.narrative || "No ASHA narrative recorded."}
                        </p>
                      </div>

                      <div className="bg-white rounded-lg p-2.5 border border-slate-200/80 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-700">
                            Facility Combined ({overrideTarget.row.facility.staffCount} staff)
                          </span>
                          <ClassificationPill
                            classification={overrideTarget.row.facility.classification}
                            label={overrideTarget.row.facility.label}
                          />
                        </div>
                        {overrideTarget.row.facility.staffDetails?.length > 0 ? (
                          <div className="space-y-1 pt-1 border-t border-slate-100">
                            {overrideTarget.row.facility.staffDetails.map((st, idx) => (
                              <div key={idx} className="text-slate-600 flex items-start gap-2">
                                <span className="font-semibold text-slate-700 shrink-0">
                                  {st.staffName} ({st.designation}):
                                </span>
                                <span className="truncate">
                                  {st.label}
                                  {st.narrative ? ` — ${st.narrative}` : ""}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-slate-400">No facility staff responses recorded.</p>
                        )}
                      </div>

                      {overrideTarget.row.doctorDetails?.length > 0 && (
                        <div className="bg-white rounded-lg p-2.5 border border-teal-200/80 space-y-1">
                          <span className="font-bold text-teal-900 block">
                            Linked Doctor Input
                          </span>
                          {overrideTarget.row.doctorDetails.map((dl, idx) => (
                            <div key={idx} className="text-slate-600">
                              <strong className="text-slate-800">{dl.doctorName}:</strong>{" "}
                              {dl.label}
                              {dl.narrative ? ` — ${dl.narrative}` : ""}
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="bg-white rounded-lg p-2.5 border border-slate-200/80">
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-bold text-slate-700">
                            {overrideTarget.row.primarySource.personName} ({overrideTarget.row.primarySource.questionCode})
                          </span>
                          <ClassificationPill
                            classification={overrideTarget.row.primarySource.classification}
                            label={overrideTarget.row.primarySource.label}
                          />
                        </div>
                        <p className="text-slate-600 leading-relaxed">
                          {overrideTarget.row.primarySource.narrative || "No narrative recorded."}
                        </p>
                      </div>

                      <div className="bg-white rounded-lg p-2.5 border border-slate-200/80 flex items-center justify-between">
                        <span className="font-bold text-slate-700">
                          {overrideTarget.row.secondarySource.roleLabel} ({overrideTarget.row.secondarySource.totalCount})
                        </span>
                        <ClassificationPill
                          classification={overrideTarget.row.secondarySource.classification}
                          label={overrideTarget.row.secondarySource.label}
                        />
                      </div>

                      <div className="bg-white rounded-lg p-2.5 border border-slate-200/80 flex items-center justify-between">
                        <span className="font-bold text-slate-700">
                          {overrideTarget.row.tertiarySource.roleLabel} ({overrideTarget.row.tertiarySource.totalCount})
                        </span>
                        <ClassificationPill
                          classification={overrideTarget.row.tertiarySource.classification}
                          label={overrideTarget.row.tertiarySource.label}
                        />
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {modalError && (
              <div className="p-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-[11px]">
                {modalError}
              </div>
            )}

            <div>
              <label
                htmlFor="final-status-select"
                className="block text-slate-800 font-bold mb-1.5"
              >
                Final status
              </label>
              <select
                id="final-status-select"
                value={modalFinalStatus}
                onChange={(e) => setModalFinalStatus(e.target.value)}
                className="w-full rounded-xl border-2 border-emerald-600/80 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              >
                {VERIFICATION_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 mt-1">
                {
                  VERIFICATION_STATUS_OPTIONS.find((o) => o.key === modalFinalStatus)
                    ?.description
                }
              </p>
            </div>

            <div>
              <label
                htmlFor="override-reason-input"
                className="block text-slate-800 font-bold mb-1.5"
              >
                {isConfirmingFirstReview
                  ? "Review remarks (optional)"
                  : "Reason (required)"}
              </label>
              <textarea
                id="override-reason-input"
                rows={3}
                value={modalReason}
                onChange={(e) => setModalReason(e.target.value)}
                placeholder={
                  isConfirmingFirstReview
                    ? "Optional notes confirming this automatic triangulation status..."
                    : "Explain why the automatic status is being overridden..."
                }
                className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs text-slate-900 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>

            <div>
              <label
                htmlFor="override-notes-input"
                className="block text-slate-700 font-semibold mb-1"
              >
                Additional reviewer notes (optional)
              </label>
              <input
                id="override-notes-input"
                type="text"
                value={modalNotes}
                onChange={(e) => setModalNotes(e.target.value)}
                placeholder="Follow-up action or supervisor reference..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <div>
                {overrideTarget.row.isOverridden && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={submittingOverride}
                    onClick={handleResetOverride}
                    className="text-xs rounded-xl border-rose-200 text-rose-700 hover:bg-rose-50"
                  >
                    Reset to Automatic
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={submittingOverride}
                  onClick={closeOverrideModal}
                  className="text-xs rounded-xl"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={
                    submittingOverride ||
                    (!isConfirmingFirstReview && modalReason.trim().length < 3)
                  }
                  className="text-xs rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-emerald-700/40"
                >
                  {submittingOverride
                    ? "Saving..."
                    : isConfirmingFirstReview
                    ? "Submit review"
                    : "Save override"}
                </Button>
              </div>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

function ActionButton({ row, onOpenOverride }) {
  return (
    <button
      type="button"
      onClick={onOpenOverride}
      className={`inline-flex items-center justify-center px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
        !row.isReviewed
          ? "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 shadow-2xs"
          : row.isOverridden
          ? "border-emerald-300 bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100"
          : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50 hover:border-slate-400"
      }`}
    >
      {!row.isReviewed ? "Review" : row.isOverridden ? "Edit override" : "Override"}
    </button>
  );
}

function ReviewHistoryBlock({ row }) {
  if (!row.isOverridden && (!row.history || row.history.length === 0)) return null;

  return (
    <div className="bg-white rounded-xl border border-emerald-200/80 p-3.5 space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
          <ClockIcon className="w-3.5 h-3.5 text-emerald-600" />
          <span>Review & Override History</span>
        </div>
        {row.isOverridden && row.overriddenBy && (
          <span className="text-[11px] text-slate-500">
            Active override by <strong>{row.overriddenBy.name || row.overriddenBy.email}</strong> on{" "}
            {row.overriddenAt ? new Date(row.overriddenAt).toLocaleString() : ""}
          </span>
        )}
      </div>

      {row.isOverridden && (
        <div className="text-xs bg-emerald-50/70 border border-emerald-200/70 rounded-lg p-2.5 text-slate-800">
          <strong>Current Override Reason:</strong> {row.overrideReason}
          {row.reviewerNotes && (
            <div className="text-[11px] text-slate-600 mt-1">
              <strong>Notes:</strong> {row.reviewerNotes}
            </div>
          )}
        </div>
      )}

      {row.history && row.history.length > 0 && (
        <div className="space-y-1.5 pt-1">
          {row.history
            .slice()
            .reverse()
            .map((h, i) => (
              <div
                key={i}
                className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100"
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono uppercase text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">
                    {h.action.replace(/_/g, " ")}
                  </span>
                  <span>
                    {VERIFICATION_STATUS_LABELS[h.previousStatus] || h.previousStatus} →{" "}
                    <strong>
                      {VERIFICATION_STATUS_LABELS[h.newStatus] || h.newStatus}
                    </strong>
                  </span>
                  {h.reason && <span className="text-slate-500">— “{h.reason}”</span>}
                </div>
                <span className="text-slate-400">
                  {h.changedBy?.name || h.changedBy?.email || "Admin"} ·{" "}
                  {h.changedAt ? new Date(h.changedAt).toLocaleString() : ""}
                </span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

function FamilyRow({ fam, row, isExpanded, onToggleExpand, onOpenOverride }) {
  if (!row?.family) return null;

  return (
    <>
      <tr
        onClick={onToggleExpand}
        className={`cursor-pointer transition-colors ${
          isExpanded ? "bg-emerald-50/40" : "hover:bg-slate-50/80"
        }`}
      >
        <td className="py-3 px-5">
          <div className="flex items-center gap-2">
            <span
              className={`text-[10px] text-slate-400 transition-transform ${
                isExpanded ? "rotate-90 text-emerald-600" : ""
              }`}
            >
              ▶
            </span>
            <div>
              <span className="font-bold text-slate-900 mr-1.5">{row.indicatorCode}</span>
              <span className="text-slate-600 font-medium">{row.indicatorLabel}</span>
            </div>
          </div>
        </td>

        <td className="py-3 px-3">
          <ClassificationPill
            classification={row.family.classification}
            label={row.family.label}
          />
        </td>

        <td className="py-3 px-3">
          <ClassificationPill
            classification={row.asha.classification}
            label={row.asha.label}
          />
        </td>

        <td className="py-3 px-3">
          <ClassificationPill
            classification={row.facility.classification}
            label={row.facility.label}
            extraText={
              row.facility.totalResponses > 0 ? `(${row.facility.totalResponses} staff)` : ""
            }
          />
        </td>

        <td className="py-3 px-3">
          <VerificationPill status={row.automaticStatus} />
        </td>

        <td className="py-3 px-3">
          <div className="space-y-0.5">
            <VerificationPill
              status={row.finalStatus}
              overridden={row.isOverridden}
              reviewed={row.isReviewed}
            />
            {row.isOverridden && row.overrideReason && (
              <div
                className="text-[10px] text-slate-500 truncate max-w-[180px]"
                title={row.overrideReason}
              >
                “{row.overrideReason}”
              </div>
            )}
          </div>
        </td>

        <td className="py-3 px-5 text-right" onClick={(e) => e.stopPropagation()}>
          <ActionButton row={row} onOpenOverride={onOpenOverride} />
        </td>
      </tr>

      {isExpanded && (
        <tr className="bg-slate-50/70">
          <td colSpan={7} className="px-5 py-4 border-t border-slate-200/70">
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                {/* Family */}
                <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <div className="flex items-center gap-1.5">
                      <UsersIcon className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="font-bold text-slate-800">
                        Family ({row.family.questionCode})
                      </span>
                    </div>
                    <ClassificationPill
                      classification={row.family.classification}
                      label={row.family.label}
                    />
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {row.family.narrative || (
                      <span className="text-slate-400 italic">
                        No narrative recorded for this indicator.
                      </span>
                    )}
                  </p>
                  <div className="pt-1 flex items-center justify-between text-[11px] text-slate-400">
                    <span>{row.family.respondentType}</span>
                    {row.family.responseId && (
                      <Link
                        href={`/admin/survey-responses/${row.family.responseId}`}
                        className="text-emerald-700 font-semibold hover:underline inline-flex items-center gap-1"
                      >
                        <span>{row.family.responseCode}</span>
                        <ArrowRightIcon className="w-3 h-3" />
                      </Link>
                    )}
                  </div>
                </div>

                {/* ASHA */}
                <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <div className="flex items-center gap-1.5">
                      <ShieldCheckIcon className="w-3.5 h-3.5 text-teal-600" />
                      <span className="font-bold text-slate-800">
                        ASHA ({row.asha.ashaName || "Unlinked"})
                      </span>
                    </div>
                    <ClassificationPill
                      classification={row.asha.classification}
                      label={row.asha.label}
                    />
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {row.asha.narrative || (
                      <span className="text-slate-400 italic">
                        No ASHA interview response recorded.
                      </span>
                    )}
                  </p>
                  <div className="pt-1 flex items-center justify-between text-[11px] text-slate-400">
                    <span>{row.asha.questionCode}</span>
                    {row.asha.responseId && (
                      <Link
                        href={`/admin/survey-responses/${row.asha.responseId}`}
                        className="text-emerald-700 font-semibold hover:underline inline-flex items-center gap-1"
                      >
                        <span>{row.asha.responseCode}</span>
                        <ArrowRightIcon className="w-3 h-3" />
                      </Link>
                    )}
                  </div>
                </div>

                {/* Facility Staff */}
                <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <div className="flex items-center gap-1.5">
                      <BuildingIcon className="w-3.5 h-3.5 text-sky-600" />
                      <span className="font-bold text-slate-800">
                        Facility Staff ({row.facility.totalResponses})
                      </span>
                    </div>
                    <ClassificationPill
                      classification={row.facility.classification}
                      label={row.facility.label}
                    />
                  </div>

                  {row.facility.staffDetails?.length > 0 ? (
                    <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                      {row.facility.staffDetails.map((st, idx) => (
                        <div
                          key={st.responseId || idx}
                          className="p-2 rounded-lg bg-slate-50 border border-slate-100 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="truncate">
                              <span className="font-semibold text-slate-800">{st.staffName}</span>
                              <span className="text-[10px] text-slate-500 ml-1">
                                ({st.designation})
                              </span>
                            </div>
                            <ClassificationPill
                              classification={st.classification}
                              label={st.label}
                            />
                          </div>
                          {st.narrative && (
                            <p className="text-[11px] text-slate-600 leading-snug">
                              {st.narrative}
                            </p>
                          )}
                          <div className="text-right">
                            <Link
                              href={`/admin/survey-responses/${st.responseId}`}
                              className="text-[10px] text-emerald-700 font-semibold hover:underline"
                            >
                              Inspect {st.responseCode} →
                            </Link>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 italic">
                      No facility staff interviews recorded for {fam.facility?.name || "this facility"}.
                    </p>
                  )}
                </div>
              </div>

              {/* Linked Doctor & Light-Touch Context */}
              {(row.doctorDetails?.length > 0 || row.lightTouch) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {row.doctorDetails?.length > 0 && (
                    <div className="bg-white rounded-xl border border-teal-200/80 p-3.5 space-y-2">
                      <div className="flex items-center gap-1.5 font-bold text-xs text-teal-900 border-b border-teal-100 pb-1.5">
                        <StethoscopeIcon className="w-3.5 h-3.5 text-teal-600" />
                        <span>Linked Doctor Interviews ({row.doctorDetails.length})</span>
                      </div>
                      <div className="space-y-2">
                        {row.doctorDetails.map((dl, idx) => (
                          <div key={idx} className="text-[11px] bg-teal-50/40 rounded-lg p-2 border border-teal-100 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-800">
                                {dl.doctorName} ({dl.interviewCode})
                              </span>
                              <ClassificationPill
                                classification={dl.classification}
                                label={dl.label}
                              />
                            </div>
                            {dl.narrative && <p className="text-slate-600">{dl.narrative}</p>}
                            {dl.assessment?.clinicalObservations && (
                              <p className="text-slate-700">
                                <strong>Clinical Obs:</strong> {dl.assessment.clinicalObservations}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {row.lightTouch && (
                    <div className="bg-white rounded-xl border border-sky-200/80 p-3.5 space-y-2">
                      <div className="flex items-center justify-between border-b border-sky-100 pb-1.5">
                        <span className="font-bold text-xs text-sky-900">
                          Light-Touch Follow-up ({row.lightTouch.responseCode})
                        </span>
                        <ClassificationPill
                          classification={row.lightTouch.classification}
                          label={row.lightTouch.label}
                        />
                      </div>
                      <p className="text-xs text-slate-600">
                        {row.lightTouch.narrative || "No narrative recorded."}
                      </p>
                    </div>
                  )}
                </div>
              )}

              <ReviewHistoryBlock row={row} />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function EntityRow({ row, isExpanded, onToggleExpand, onOpenOverride }) {
  if (!row?.primarySource) return null;

  const primary = row.primarySource || {};
  const secondary = row.secondarySource || {};
  const tertiary = row.tertiarySource || {};

  return (
    <>
      <tr
        onClick={onToggleExpand}
        className={`cursor-pointer transition-colors ${
          isExpanded ? "bg-emerald-50/40" : "hover:bg-slate-50/80"
        }`}
      >
        <td className="py-3 px-5">
          <div className="flex items-center gap-2">
            <span
              className={`text-[10px] text-slate-400 transition-transform ${
                isExpanded ? "rotate-90 text-emerald-600" : ""
              }`}
            >
              ▶
            </span>
            <div>
              <span className="font-bold text-slate-900 mr-1.5">{row.indicatorCode}</span>
              <span className="text-slate-600 font-medium">{row.indicatorLabel}</span>
            </div>
          </div>
        </td>

        <td className="py-3 px-3">
          <ClassificationPill
            classification={primary.classification}
            label={primary.label}
          />
        </td>

        <td className="py-3 px-3">
          <ClassificationPill
            classification={secondary.classification}
            label={secondary.label}
            extraText={secondary.totalCount > 0 ? `(${secondary.totalCount})` : ""}
          />
        </td>

        <td className="py-3 px-3">
          <ClassificationPill
            classification={tertiary.classification}
            label={tertiary.label}
            extraText={tertiary.totalCount > 0 ? `(${tertiary.totalCount})` : ""}
          />
        </td>

        <td className="py-3 px-3">
          <VerificationPill status={row.automaticStatus} />
        </td>

        <td className="py-3 px-3">
          <div className="space-y-0.5">
            <VerificationPill
              status={row.finalStatus}
              overridden={row.isOverridden}
              reviewed={row.isReviewed}
            />
            {row.isOverridden && row.overrideReason && (
              <div
                className="text-[10px] text-slate-500 truncate max-w-[180px]"
                title={row.overrideReason}
              >
                “{row.overrideReason}”
              </div>
            )}
          </div>
        </td>

        <td className="py-3 px-5 text-right" onClick={(e) => e.stopPropagation()}>
          <ActionButton row={row} onOpenOverride={onOpenOverride} />
        </td>
      </tr>

      {isExpanded && (
        <tr className="bg-slate-50/70">
          <td colSpan={7} className="px-5 py-4 border-t border-slate-200/70">
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                {/* Primary Source */}
                <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="font-bold text-slate-800">
                      {row.primarySource.personName} ({row.primarySource.questionCode})
                    </span>
                    <ClassificationPill
                      classification={row.primarySource.classification}
                      label={row.primarySource.label}
                    />
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {row.primarySource.narrative || (
                      <span className="text-slate-400 italic">No narrative recorded.</span>
                    )}
                  </p>
                  {row.primarySource.responseId && (
                    <div className="text-right text-[11px]">
                      <Link
                        href={`/admin/survey-responses/${row.primarySource.responseId}`}
                        className="text-emerald-700 font-semibold hover:underline"
                      >
                        Inspect {row.primarySource.responseCode} →
                      </Link>
                    </div>
                  )}
                </div>

                {/* Linked / Catchment Families */}
                <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="font-bold text-slate-800">
                      {row.secondarySource.roleLabel} ({row.secondarySource.totalCount})
                    </span>
                    <ClassificationPill
                      classification={row.secondarySource.classification}
                      label={row.secondarySource.label}
                    />
                  </div>
                  {row.secondarySource.details?.length > 0 ? (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {row.secondarySource.details.map((f, idx) => (
                        <div key={idx} className="p-2 rounded-lg bg-slate-50 border border-slate-100 text-[11px] space-y-0.5">
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-semibold text-slate-800">{f.familyCode}</span>
                            <ClassificationPill classification={f.classification} label={f.label} />
                          </div>
                          {f.narrative && <p className="text-slate-600">{f.narrative}</p>}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 italic">No linked family responses.</p>
                  )}
                </div>

                {/* Facility / ASHA Peers */}
                <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="font-bold text-slate-800">
                      {row.tertiarySource.roleLabel} ({row.tertiarySource.totalCount})
                    </span>
                    <ClassificationPill
                      classification={row.tertiarySource.classification}
                      label={row.tertiarySource.label}
                    />
                  </div>
                  {row.tertiarySource.details?.length > 0 ? (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {row.tertiarySource.details.map((p, idx) => (
                        <div key={idx} className="p-2 rounded-lg bg-slate-50 border border-slate-100 text-[11px] space-y-0.5">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-800">
                              {p.staffName} ({p.designation})
                            </span>
                            <ClassificationPill classification={p.classification} label={p.label} />
                          </div>
                          {p.narrative && <p className="text-slate-600">{p.narrative}</p>}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 italic">No peer responses recorded.</p>
                  )}
                </div>
              </div>

              <ReviewHistoryBlock row={row} />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
