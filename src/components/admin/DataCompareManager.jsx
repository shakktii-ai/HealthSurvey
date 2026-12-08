"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import {
  CheckCircleIcon,
  AlertCircleIcon,
  DatabaseIcon,
  RefreshIcon,
  SearchIcon,
  ShieldCheckIcon,
  ArrowRightIcon,
} from "@/components/common/Icons";

const ROW_STATUS_META = {
  exact_match: {
    label: "100% Exact Match",
    badge: "bg-emerald-100 text-emerald-800 border-emerald-300",
    rowAccent: "border-l-4 border-l-emerald-500",
  },
  partial_mismatch: {
    label: "Difference Found",
    badge: "bg-amber-100 text-amber-800 border-amber-300",
    rowAccent: "border-l-4 border-l-amber-500",
  },
  missing_in_db: {
    label: "Missing in DB",
    badge: "bg-rose-100 text-rose-800 border-rose-300",
    rowAccent: "border-l-4 border-l-rose-500",
  },
};

const FIELD_STATUS_META = {
  exact_match: {
    label: "Exact Match",
    cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  both_empty: {
    label: "Both Empty",
    cls: "bg-slate-100 text-slate-600 border-slate-200",
  },
  mismatch: {
    label: "Mismatch",
    cls: "bg-amber-50 text-amber-800 border-amber-200",
  },
  missing_in_db: {
    label: "Missing in DB",
    cls: "bg-rose-50 text-rose-800 border-rose-200",
  },
};

function escapeCsvCell(val) {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export default function DataCompareManager() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeDatasetKey, setActiveDatasetKey] = useState("villager");
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [expandedRows, setExpandedRows] = useState({});

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/data-compare", { cache: "no-store" });
      const json = await res.json();
      if (res.ok && json.success) {
        setReport(json);
      } else {
        setError(json.error || "Failed to load CSV vs Database comparison report.");
      }
    } catch (err) {
      console.error("Fetch data-compare error:", err);
      setError("Network error while comparing CSV files with production database.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/data-compare", { cache: "no-store" })
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (!active) return;
        if (ok && json.success) {
          setReport(json);
          setError("");
        } else {
          setError(json.error || "Failed to load CSV vs Database comparison report.");
        }
      })
      .catch((err) => {
        if (!active) return;
        console.error("Fetch data-compare error:", err);
        setError("Network error while comparing CSV files with production database.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const datasets = useMemo(() => report?.datasets || [], [report]);
  const additionalDbResponses = useMemo(
    () => report?.additionalDbResponses || [],
    [report]
  );

  const activeDataset = useMemo(
    () => datasets.find((d) => d.key === activeDatasetKey) || null,
    [datasets, activeDatasetKey]
  );

  const filteredRows = useMemo(() => {
    if (!activeDataset?.rows) return [];
    const q = searchTerm.trim().toLowerCase();
    return activeDataset.rows.filter((row) => {
      if (statusFilter !== "all" && row.rowStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        row.csv?.respondentName,
        row.csv?.facility,
        row.csv?.villageOrType,
        row.csv?.designation,
        row.db?.responseCode,
        row.db?.familyCode,
        row.db?.facilityName,
        row.db?.villageName,
        row.db?.linkedDoctorInterview?.interviewCode,
        ...(row.questions || []).flatMap((item) => [
          item.questionCode,
          item.csv?.narrative,
          item.db?.rawValue,
        ]),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [activeDataset, searchTerm, statusFilter]);

  const toggleRow = (datasetKey, rowNumber) => {
    const key = `${datasetKey}:${rowNumber}`;
    setExpandedRows((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const expandAllVisible = (expand) => {
    if (!activeDataset) return;
    const next = { ...expandedRows };
    for (const row of filteredRows) {
      next[`${activeDataset.key}:${row.rowNumber}`] = expand;
    }
    setExpandedRows(next);
  };

  const handleExportProofCsv = () => {
    if (!report) return;
    const headers = [
      "Dataset",
      "CSV File",
      "CSV Row #",
      "Row Match Status",
      "CSV Respondent",
      "DB Response Code",
      "DB Family/Doc Code",
      "CSV Facility",
      "DB Facility",
      "CSV Date",
      "DB Submitted Date",
      "Question Code",
      "Question Match Status",
      "CSV Expected Text",
      "DB Stored Value",
    ];

    const lines = [headers.map(escapeCsvCell).join(",")];
    for (const ds of report.datasets || []) {
      for (const row of ds.rows || []) {
        for (const q of row.questions || []) {
          lines.push(
            [
              ds.title,
              ds.fileName,
              row.rowNumber,
              row.rowStatus,
              row.csv?.respondentName,
              row.db?.responseCode || "NOT FOUND",
              row.db?.familyCode || row.db?.linkedDoctorInterview?.interviewCode || "",
              row.csv?.facility,
              row.db?.facilityName || "",
              row.csv?.interviewDateRaw,
              row.db?.submittedDateIso || "",
              q.questionCode,
              q.status,
              q.csv?.expectedValue || "",
              q.db?.rawValue || "",
            ]
              .map(escapeCsvCell)
              .join(",")
          );
        }
      }
    }

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `csv-vs-db-verification-proof-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !report) {
    return (
      <Card className="border-slate-200">
        <CardContent className="p-12 text-center space-y-3">
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 animate-pulse">
            <DatabaseIcon className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-slate-800">
            Comparing raw CSV files against live Production MongoDB...
          </p>
          <p className="text-xs text-slate-500">
            Reading all 3 CSV files and cross-checking 300+ answers in MongoDB.
          </p>
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className="border-rose-200 bg-rose-50/40">
        <CardContent className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertCircleIcon className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-rose-900">
                Comparison Failed
              </h3>
              <p className="text-xs text-rose-700 mt-0.5">{error}</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={fetchReport}>
            Retry Live Check
          </Button>
        </CardContent>
      </Card>
    );
  }

  const totals = report?.overallTotals || {};
  const conn = report?.connection || {};
  const rowPct = totals.csvTotalRows
    ? Math.round((totals.exactMatchRows / totals.csvTotalRows) * 100)
    : 0;
  const qPct = totals.totalQuestions
    ? Math.round((totals.matchedQuestions / totals.totalQuestions) * 100)
    : 0;

  return (
    <div className="space-y-6">
      {/* Live DB Verification Strip */}
      <Card className="border-emerald-200 bg-gradient-to-r from-emerald-50/90 via-white to-teal-50/80 shadow-xs">
        <CardContent className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
              <ShieldCheckIcon className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-slate-900">
                  Live Production Database Proof
                </span>
                <Badge
                  variant={totals.missingRows === 0 && totals.discrepancyRows === 0 ? "success" : "warning"}
                  size="sm"
                >
                  {totals.exactMatchRows} / {totals.csvTotalRows} CSV Rows Verified ({rowPct}%)
                </Badge>
              </div>
              <p className="text-xs text-slate-600">
                Connected DB: <span className="font-mono font-semibold text-slate-800">{conn.dbName}</span>{" "}
                on <span className="font-mono text-slate-700">{conn.dbHost}</span> • Checked{" "}
                {conn.checkedAt ? new Date(conn.checkedAt).toLocaleString() : "just now"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={fetchReport}
              disabled={loading}
            >
              <RefreshIcon className={`w-3.5 h-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
              Re-verify Live DB
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleExportProofCsv}
            >
              Export Proof CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.print()}
            >
              Print Report
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Overall KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              CSV Interviews Checked
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1">
              {totals.matchedRows} / {totals.csvTotalRows}
            </div>
            <div className="text-xs text-emerald-700 mt-1 font-medium">
              Across 3 client CSV files
            </div>
          </CardContent>
        </Card>

        <Card className="border-emerald-200 bg-emerald-50/40">
          <CardContent className="p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
              100% Exact Text Match
            </div>
            <div className="text-2xl font-bold text-emerald-900 mt-1">
              {totals.exactMatchRows} / {totals.csvTotalRows} ({rowPct}%)
            </div>
            <div className="text-xs text-emerald-700 mt-1 font-medium">
              {totals.discrepancyRows} differences • {totals.missingRows} missing
            </div>
          </CardContent>
        </Card>

        <Card className="border-teal-200 bg-teal-50/40">
          <CardContent className="p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-teal-800">
              Question Answers Matched
            </div>
            <div className="text-2xl font-bold text-teal-900 mt-1">
              {totals.matchedQuestions} / {totals.totalQuestions} ({qPct}%)
            </div>
            <div className="text-xs text-teal-700 mt-1 font-medium">
              Every B1 & C1–C9 field verified
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200">
          <CardContent className="p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Production DB Totals
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1">
              {totals.dbCollections?.totalSurveyResponses ?? 0} Responses
            </div>
            <div className="text-xs text-slate-600 mt-1">
              {totals.dbCollections?.totalFamilies ?? 0} Families •{" "}
              {totals.dbCollections?.totalDoctorInterviews ?? 0} Doctor Interviews
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Dataset Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {datasets.map((ds) => {
          const isActive = activeDatasetKey === ds.key;
          const allOk =
            ds.summary.matchedRows === ds.summary.csvRows &&
            ds.summary.discrepancyRows === 0 &&
            ds.summary.missingRows === 0;
          return (
            <button
              key={ds.key}
              type="button"
              onClick={() => setActiveDatasetKey(ds.key)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                isActive
                  ? "bg-slate-900 text-white border-slate-900 shadow-sm"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <span>{ds.title}</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  allOk
                    ? isActive
                      ? "bg-emerald-500 text-white"
                      : "bg-emerald-100 text-emerald-800"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {ds.summary.exactMatchRows}/{ds.summary.csvRows}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setActiveDatasetKey("additional_db")}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
            activeDatasetKey === "additional_db"
              ? "bg-slate-900 text-white border-slate-900 shadow-sm"
              : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
          }`}
        >
          <span>Pre-existing / Other DB Records</span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
              activeDatasetKey === "additional_db"
                ? "bg-slate-700 text-white"
                : "bg-slate-100 text-slate-700"
            }`}
          >
            {additionalDbResponses.length}
          </span>
        </button>
      </div>

      {/* View: Pre-existing / Other DB Records */}
      {activeDatasetKey === "additional_db" ? (
        <Card className="border-slate-200">
          <CardContent className="p-5 space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Additional Database Survey Responses (Non-CSV Records)
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Total DB responses ({totals.dbCollections?.totalSurveyResponses ?? 0}) ={" "}
                <strong>{totals.matchedRows} CSV-imported responses</strong> +{" "}
                <strong>{additionalDbResponses.length} pre-existing / earlier records</strong>{" "}
                already present in MongoDB before CSV import.
              </p>
            </div>

            {additionalDbResponses.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">
                No extra non-CSV SurveyResponse records found in DB.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">Response Code</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3">Respondent / Family</th>
                      <th className="py-2.5 px-3">Facility & Village</th>
                      <th className="py-2.5 px-3">Answers</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {additionalDbResponses.map((rec) => (
                      <tr key={rec.responseId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                          {rec.responseCode}
                        </td>
                        <td className="py-2.5 px-3 uppercase text-[11px] font-semibold text-slate-600">
                          {rec.category}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-800">{rec.respondentName || "—"}</div>
                          {rec.familyCode && (
                            <div className="text-[11px] text-slate-500 font-mono">{rec.familyCode}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">
                          {rec.facilityName || "—"}
                          {rec.villageName ? ` · ${rec.villageName}` : ""}
                        </td>
                        <td className="py-2.5 px-3 font-mono">{rec.answersCount}</td>
                        <td className="py-2.5 px-3">
                          <Badge variant="neutral" size="sm">
                            {rec.status}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <Link
                            href={`/admin/survey-responses/${rec.responseId}`}
                            className="inline-flex items-center gap-1 text-emerald-700 font-semibold hover:underline"
                          >
                            View <ArrowRightIcon className="w-3 h-3" />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : activeDataset ? (
        <div className="space-y-4">
          {/* Active CSV File Info + Controls */}
          <Card className="border-slate-200">
            <CardContent className="p-4 space-y-3">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900">{activeDataset.title}</h3>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                      public/{activeDataset.fileName}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">{activeDataset.description}</p>
                </div>
                <div className="text-xs font-semibold text-slate-700">
                  {activeDataset.summary.matchedQuestions} / {activeDataset.summary.totalQuestions}{" "}
                  answers verified ({activeDataset.summary.csvColumnCount} CSV columns)
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <SearchIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search name, facility, village, RES code, or answer text..."
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    aria-label="Filter by match status"
                    className="px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="all">All rows ({activeDataset.rows.length})</option>
                    <option value="exact_match">
                      Exact Match ({activeDataset.summary.exactMatchRows})
                    </option>
                    <option value="partial_mismatch">
                      Differences ({activeDataset.summary.discrepancyRows})
                    </option>
                    <option value="missing_in_db">
                      Missing in DB ({activeDataset.summary.missingRows})
                    </option>
                  </select>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => expandAllVisible(true)}
                  >
                    Expand All
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => expandAllVisible(false)}
                  >
                    Collapse All
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Row-by-Row Side-by-Side Comparison List */}
          {filteredRows.length === 0 ? (
            <Card className="border-slate-200">
              <CardContent className="p-10 text-center text-xs text-slate-500">
                No CSV rows match your active search/filter.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {filteredRows.map((row) => {
                const isExpanded = Boolean(
                  expandedRows[`${activeDataset.key}:${row.rowNumber}`]
                );
                const meta =
                  ROW_STATUS_META[row.rowStatus] || ROW_STATUS_META.partial_mismatch;

                return (
                  <Card
                    key={`${activeDataset.key}-${row.rowNumber}`}
                    className={`border-slate-200 overflow-hidden ${meta.rowAccent}`}
                  >
                    {/* Summary Row Header */}
                    <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 flex-1">
                        {/* Column 1: CSV Respondent vs DB Respondent */}
                        <div>
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            <span>CSV Row #{row.rowNumber}</span>
                            {row.db?.responseCode && (
                              <span className="font-mono text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                                {row.db.responseCode}
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-bold text-slate-900 mt-0.5">
                            {row.csv.respondentName}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            DB:{" "}
                            <span className="font-medium text-slate-700">
                              {row.db?.respondentName || "Not matched"}
                            </span>
                            {row.db?.familyCode ? ` (${row.db.familyCode})` : ""}
                          </div>
                        </div>

                        {/* Column 2: Facility CSV vs DB */}
                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Facility (CSV → DB)
                          </div>
                          <div className="text-xs font-semibold text-slate-800 mt-0.5">
                            {row.csv.facility || "—"}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            DB:{" "}
                            <span className="font-medium text-slate-700">
                              {row.db?.facilityName || "—"}
                            </span>
                          </div>
                        </div>

                        {/* Column 3: Date & Role */}
                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Date & Role
                          </div>
                          <div className="text-xs font-semibold text-slate-800 mt-0.5">
                            CSV: {row.csv.interviewDateRaw || "—"} • DB:{" "}
                            {row.db?.submittedDateIso || "—"}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {row.csv.designation}
                            {row.db?.linkedDoctorInterview && (
                              <span className="ml-1.5 font-mono text-sky-700">
                                • {row.db.linkedDoctorInterview.interviewCode} (
                                {row.db.linkedDoctorInterview.linkedFamiliesCount} fam)
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Column 4: Answer Match Counter */}
                        <div className="flex flex-col justify-center">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Answers Verification
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${meta.badge}`}
                            >
                              {row.rowStatus === "exact_match" && (
                                <CheckCircleIcon className="w-3 h-3" />
                              )}
                              {meta.label}
                            </span>
                            <span className="text-xs font-mono font-semibold text-slate-700">
                              {row.metrics.exactCount}/{row.metrics.totalQuestions} Qs
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {row.db?.responseId && (
                          <Link
                            href={`/admin/survey-responses/${row.db.responseId}`}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 transition-colors"
                          >
                            Open DB Record
                          </Link>
                        )}
                        <Button
                          variant={isExpanded ? "secondary" : "primary"}
                          size="sm"
                          onClick={() => toggleRow(activeDataset.key, row.rowNumber)}
                        >
                          {isExpanded ? "Hide Side-by-Side" : "Compare Side-by-Side"}
                        </Button>
                      </div>
                    </div>

                    {/* Expanded Side-by-Side Detail */}
                    {isExpanded && (
                      <div className="border-t border-slate-200 bg-slate-50/70 p-4 space-y-4">
                        {/* Metadata Side-by-Side Table */}
                        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                          <div className="px-3.5 py-2 bg-slate-100/80 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                            Record Metadata Comparison (Client CSV vs Production MongoDB)
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 text-xs">
                            <div className="p-3 space-y-1">
                              <div className="text-[11px] font-semibold text-slate-400">
                                Respondent & Linkages
                              </div>
                              <div>
                                <span className="text-slate-500">CSV Name:</span>{" "}
                                <span className="font-semibold text-slate-900">
                                  {row.csv.respondentName}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-500">DB Name:</span>{" "}
                                <span className="font-semibold text-emerald-800">
                                  {row.db?.respondentName || "Missing"}
                                </span>
                              </div>
                              {row.db?.familyCode && (
                                <div>
                                  <span className="text-slate-500">Family Record:</span>{" "}
                                  <span className="font-mono text-slate-800">
                                    {row.db.familyCode} ({row.db.familyHeadName})
                                  </span>
                                </div>
                              )}
                              {row.db?.stakeholderName && (
                                <div>
                                  <span className="text-slate-500">Stakeholder Record:</span>{" "}
                                  <span className="font-medium text-slate-800">
                                    {row.db.stakeholderName} ({row.db.stakeholderDesignation})
                                  </span>
                                </div>
                              )}
                            </div>

                            <div className="p-3 space-y-1">
                              <div className="text-[11px] font-semibold text-slate-400">
                                Geography & Facility
                              </div>
                              <div>
                                <span className="text-slate-500">CSV Facility:</span>{" "}
                                <span className="font-semibold text-slate-900">
                                  {row.csv.facility || "—"}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-500">DB Facility:</span>{" "}
                                <span className="font-semibold text-emerald-800">
                                  {row.db?.facilityName || "—"}
                                  {row.db?.facilityCode ? ` [${row.db.facilityCode}]` : ""}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-500">CSV Village / Type:</span>{" "}
                                <span className="text-slate-800">
                                  {row.csv.villageOrType || "—"}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-500">DB Village:</span>{" "}
                                <span className="text-slate-800">
                                  {row.db?.villageName || "—"}
                                </span>
                              </div>
                            </div>

                            <div className="p-3 space-y-1">
                              <div className="text-[11px] font-semibold text-slate-400">
                                Submission & Interview Details
                              </div>
                              <div>
                                <span className="text-slate-500">CSV Date:</span>{" "}
                                <span className="font-semibold text-slate-900">
                                  {row.csv.interviewDateRaw} ({row.csv.interviewDateIso || "—"})
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-500">DB Submitted Date:</span>{" "}
                                <span className="font-semibold text-emerald-800">
                                  {row.db?.submittedDateIso || "—"}
                                  {row.db?.dateMatches ? " ✓" : ""}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-500">Interviewer / Field Worker:</span>{" "}
                                <span className="text-slate-800">
                                  CSV: {row.csv.interviewer || "—"} | DB:{" "}
                                  {row.db?.fieldWorkerName || "—"}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-500">Round / Status:</span>{" "}
                                <span className="text-slate-800">
                                  {row.db?.surveyRoundName || "—"} • {row.db?.status || "—"}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Question-by-Question Side-by-Side Comparison */}
                        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-100/90 text-slate-700 font-semibold border-b border-slate-200">
                              <tr>
                                <th className="py-2.5 px-3 w-24">Code</th>
                                <th className="py-2.5 px-3 w-5/12">
                                  Client CSV Data (Original Sheet)
                                </th>
                                <th className="py-2.5 px-3 w-5/12">
                                  Production MongoDB Data (Stored Answer)
                                </th>
                                <th className="py-2.5 px-3 w-32 text-center">Match</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 align-top">
                              {row.questions.map((q) => {
                                const fMeta =
                                  FIELD_STATUS_META[q.status] || FIELD_STATUS_META.mismatch;
                                return (
                                  <tr key={q.questionCode} className="hover:bg-slate-50/60">
                                    <td className="py-3 px-3">
                                      <span className="font-mono font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                                        {q.questionCode}
                                      </span>
                                      {q.questionText && (
                                        <p className="text-[10px] text-slate-500 mt-1 line-clamp-3">
                                          {q.questionText}
                                        </p>
                                      )}
                                    </td>

                                    {/* CSV Column */}
                                    <td className="py-3 px-3 space-y-1.5">
                                      {q.csv.classification && (
                                        <div>
                                          <span className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                                            CSV Sheet Tag: {q.csv.classification}
                                          </span>
                                        </div>
                                      )}
                                      <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap">
                                        {q.csv.narrative || (
                                          <span className="italic text-slate-400">
                                            (No narrative text in CSV cell)
                                          </span>
                                        )}
                                      </p>
                                      {q.csv.notes && (
                                        <p className="text-[11px] text-slate-500">
                                          Notes: {q.csv.notes}
                                        </p>
                                      )}
                                    </td>

                                    {/* DB Column */}
                                    <td className="py-3 px-3 space-y-1.5">
                                      {q.db.exists ? (
                                        <>
                                          <p className="text-xs text-slate-900 leading-relaxed whitespace-pre-wrap">
                                            {q.db.rawValue || (
                                              <span className="italic text-slate-400">(Empty)</span>
                                            )}
                                          </p>
                                          {q.db.reviewClassification && (
                                            <div>
                                              <span className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                                                Interview Review Rating: {q.db.reviewClassification}
                                              </span>
                                            </div>
                                          )}
                                        </>
                                      ) : (
                                        <span className="italic text-rose-600">
                                          No answer document stored for {q.questionCode}
                                        </span>
                                      )}
                                    </td>

                                    {/* Match Status */}
                                    <td className="py-3 px-3 text-center">
                                      <span
                                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${fMeta.cls}`}
                                      >
                                        {fMeta.label}
                                      </span>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
