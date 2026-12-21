"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import { SearchIcon, AlertCircleIcon, StarIcon } from "@/components/common/Icons";

function formatShortDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "—";
  return d.toISOString().slice(0, 10);
}

export default function ResponseCodingList() {
  const [filters, setFilters] = useState({
    projectId: "",
    surveyRoundId: "",
    facilityId: "",
    category: "",
    codingStatus: "all",
    search: "",
  });

  const [page, setPage] = useState(1);
  const [data, setData] = useState({
    context: { project: null, projects: [], rounds: [], facilities: [] },
    summary: { total: 0, complete: 0, inProgress: 0, notStarted: 0 },
    items: [],
    pagination: { total: 0, page: 1, limit: 20, totalPages: 1 },
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const buildParams = useCallback(() => {
    const q = new URLSearchParams();
    if (filters.projectId) q.set("projectId", filters.projectId);
    if (filters.surveyRoundId) q.set("surveyRoundId", filters.surveyRoundId);
    if (filters.facilityId) q.set("facilityId", filters.facilityId);
    if (filters.category) q.set("category", filters.category);
    if (filters.codingStatus && filters.codingStatus !== "all") {
      q.set("codingStatus", filters.codingStatus);
    }
    if (filters.search.trim()) q.set("search", filters.search.trim());
    q.set("page", String(page));
    q.set("limit", "20");
    return q;
  }, [filters, page]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);
    const q = buildParams();

    fetch(`/api/admin/response-coding?${q.toString()}`, { signal: controller.signal })
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (!active) return;
        if (ok && json.success) {
          setData(json);
          setError("");
        } else {
          setError(json.error || "Failed to load interviews for review.");
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err?.name === "AbortError") {
          setError("Request timed out while loading interviews. Please retry.");
          return;
        }
        console.error("Load interview reviews error:", err);
        setError("Network error while loading interview reviews.");
      })
      .finally(() => {
        clearTimeout(timeoutId);
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [buildParams]);

  const updateFilter = (key, value) => {
    setLoading(true);
    setPage(1);
    setFilters((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "projectId") {
        next.surveyRoundId = "";
        next.facilityId = "";
      }
      return next;
    });
  };

  const { context, summary, items, pagination } = data;
  const activeProjectId = filters.projectId || context.project?.id || "";

  return (
    <div className="space-y-5">
      {/* Summary Chips */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { key: "all", label: "Total Interviews", count: summary.total, tone: "border-slate-200 bg-white text-slate-900" },
          { key: "not_started", label: "Not Started", count: summary.notStarted, tone: "border-stone-200 bg-stone-50/70 text-stone-800" },
          { key: "in_progress", label: "In Progress", count: summary.inProgress, tone: "border-amber-200 bg-amber-50/60 text-amber-900" },
          { key: "complete", label: "Completed", count: summary.complete, tone: "border-emerald-200 bg-emerald-50/60 text-emerald-900" },
        ].map((chip) => {
          const active = filters.codingStatus === chip.key;
          return (
            <button
              key={chip.key}
              type="button"
              onClick={() => updateFilter("codingStatus", chip.key)}
              className={`text-left rounded-xl border p-3.5 transition-all shadow-2xs hover:shadow-sm cursor-pointer ${
                chip.tone
              } ${active ? "ring-2 ring-emerald-600 border-emerald-500" : ""}`}
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider opacity-75">
                {chip.label}
              </div>
              <div className="text-2xl font-bold mt-1">{chip.count}</div>
            </button>
          );
        })}
      </div>

      {/* Filter Bar (matches Screenshot 1: Rounds, Facilities, Types + Project & Search) */}
      <Card className="border-slate-200 shadow-xs">
        <CardContent className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            {(context.projects || []).length > 1 && (
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Project
                </label>
                <select
                  value={activeProjectId}
                  onChange={(e) => updateFilter("projectId", e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:outline-emerald-500"
                >
                  {(context.projects || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Round
              </label>
              <select
                value={filters.surveyRoundId}
                onChange={(e) => updateFilter("surveyRoundId", e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:outline-emerald-500"
              >
                <option value="">All rounds</option>
                {(context.rounds || []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Facility
              </label>
              <select
                value={filters.facilityId}
                onChange={(e) => updateFilter("facilityId", e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:outline-emerald-500"
              >
                <option value="">All facilities</option>
                {(context.facilities || []).map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Type
              </label>
              <select
                value={filters.category}
                onChange={(e) => updateFilter("category", e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:outline-emerald-500"
              >
                <option value="">All types</option>
                <option value="family">Family</option>
                <option value="asha">ASHA</option>
                <option value="facility_staff">Facility staff</option>
                <option value="doctor">Doctor</option>
                <option value="light_touch">Light-touch</option>
                <option value="govt_official">Government official</option>
              </select>
            </div>

            <div className={(context.projects || []).length > 1 ? "" : "lg:col-span-2"}>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Search
              </label>
              <div className="relative">
                <SearchIcon className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search designation, FAM code, PHC, enumerator, reviewer..."
                  value={filters.search}
                  onChange={(e) => updateFilter("search", e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 py-2 text-xs text-slate-800 focus:outline-emerald-500"
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {error && (
        <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs flex items-center gap-2">
          <AlertCircleIcon className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 2-Column Coding Cards Grid (matches Screenshot 1) */}
      {loading && items.length === 0 ? (
        <Card className="border-slate-200">
          <CardContent className="p-12 text-center text-xs text-slate-500">
            Loading interviews for review...
          </CardContent>
        </Card>
      ) : items.length === 0 ? (
        <Card className="border-slate-200">
          <CardContent className="p-12 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700">
              No submitted interviews match your filters
            </p>
            <p className="text-xs text-slate-500">
              Try clearing round, facility, or type filters.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {items.map((item) => {
            const pct =
              item.totalCodable > 0
                ? Math.round((item.codedCount / item.totalCodable) * 100)
                : 0;

            return (
              <Link
                key={item.id}
                href={`/admin/survey-responses/coding/${item.id}`}
                className="group block bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs hover:shadow-md hover:border-emerald-400 transition-all"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-mono text-sm font-bold text-emerald-800 group-hover:text-emerald-700 truncate">
                      {item.title}
                    </h3>
                    {item.subtitleName && item.subtitleName !== item.title && (
                      <p className="text-xs text-slate-500 font-medium truncate">
                        {item.subtitleName} · {item.responseCode}
                      </p>
                    )}
                  </div>

                  <span className="shrink-0 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-stone-100 text-stone-700 border border-stone-200">
                    {item.roundName || item.roundCode || "Round"}
                  </span>
                </div>

                <div className="mt-2 text-xs text-slate-700 font-medium">
                  {item.categoryLabel} · {item.facilityName} · {formatShortDate(item.interviewDate)}
                </div>

                <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span className="truncate">
                    Enumerator <strong className="font-semibold text-slate-700">{item.enumeratorName}</strong>
                    {" · "}
                    Reviewer{" "}
                    <strong className="font-semibold text-slate-700">
                      {item.coderName || "Unassigned"}
                    </strong>
                  </span>

                  {item.starredCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-amber-600 font-semibold shrink-0">
                      <StarIcon className="w-3.5 h-3.5" filled />
                      <span>{item.starredCount}</span>
                    </span>
                  )}
                </div>

                {/* Progress Bar */}
                <div className="mt-4 flex items-center gap-3">
                  <div className="flex-1 h-2 rounded-full bg-stone-200/80 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        pct >= 100
                          ? "bg-emerald-700"
                          : pct > 0
                          ? "bg-emerald-600"
                          : "bg-stone-300"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="text-xs font-mono font-semibold text-slate-700 tabular-nums shrink-0">
                    {item.codedCount}/{item.totalCodable}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between px-4 py-3 bg-white rounded-2xl border border-slate-200 text-xs text-slate-600 shadow-2xs">
          <div>
            Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} interviews)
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
    </div>
  );
}
