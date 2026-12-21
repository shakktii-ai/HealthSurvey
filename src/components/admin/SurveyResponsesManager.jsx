"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import {
  ClipboardIcon,
  SearchIcon,
  CalendarIcon,
  CheckCircleIcon,
  ClockIcon,
  HomeIcon,
  UsersIcon,
  StethoscopeIcon,
  ShieldCheckIcon,
  BuildingIcon,
  ArrowRightIcon,
  GridIcon,
  ListIcon,
  FilterIcon,
} from "@/components/common/Icons";

export default function SurveyResponsesManager() {
  const [projects, setProjects] = useState([]);
  const [rounds, setRounds] = useState([]);
  const [viewMode, setViewMode] = useState("cards"); // "cards" | "table"

  const [filters, setFilters] = useState({
    projectId: "",
    surveyRoundId: "",
    category: "",
    status: "",
    search: "",
    startDate: "",
    endDate: "",
  });

  const [responsesData, setResponsesData] = useState({
    items: [],
    pagination: { total: 0, page: 1, limit: 24, totalPages: 1 },
  });

  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/admin/projects")
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        if (data.success && data.items) setProjects(data.items);
      })
      .catch((err) => console.error("Error loading projects:", err));

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (filters.projectId) {
      fetch(`/api/admin/survey-rounds?projectId=${filters.projectId}`)
        .then((r) => r.json())
        .then((data) => {
          if (!active) return;
          if (data.success && data.items) setRounds(data.items);
          else setRounds([]);
        })
        .catch(() => {
          if (active) setRounds([]);
        });
    } else {
      Promise.resolve().then(() => {
        if (active) setRounds([]);
      });
    }

    return () => {
      active = false;
    };
  }, [filters.projectId]);

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);
    const q = new URLSearchParams();
    if (filters.projectId) q.append("projectId", filters.projectId);
    if (filters.surveyRoundId) q.append("surveyRoundId", filters.surveyRoundId);
    if (filters.category) q.append("category", filters.category);
    if (filters.status) q.append("status", filters.status);
    if (filters.search) q.append("search", filters.search);
    if (filters.startDate) q.append("startDate", filters.startDate);
    if (filters.endDate) q.append("endDate", filters.endDate);
    q.append("page", page);
    q.append("limit", 24);

    fetch(`/api/admin/survey-responses?${q.toString()}`, { signal: controller.signal })
      .then((res) => res.json())
      .then((data) => {
        if (!isMounted) return;
        if (data.success) {
          setResponsesData(data);
          setError("");
        } else {
          setError(data.error || "Failed to load responses.");
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err?.name === "AbortError") {
          setError("Request timed out while loading survey responses.");
          return;
        }
        console.error("Fetch responses error:", err);
        setError("Network error while connecting to responses service.");
      })
      .finally(() => {
        clearTimeout(timeoutId);
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [filters, page]);

  const getStatusBadge = (st) => {
    switch (st) {
      case "submitted":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Submitted
          </span>
        );
      case "amended":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
            Amended
          </span>
        );
      case "draft":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            Draft
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700 border border-slate-200">
            {st}
          </span>
        );
    }
  };

  const getCategoryDetails = (cat) => {
    switch (cat) {
      case "family":
        return {
          label: "Family Survey",
          badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
          icon: HomeIcon,
          borderAccent: "group-hover:border-blue-400",
        };
      case "asha":
        return {
          label: "ASHA Worker",
          badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
          icon: ShieldCheckIcon,
          borderAccent: "group-hover:border-amber-400",
        };
      case "facility_staff":
      case "doctor":
        return {
          label: "Facility Staff / Doctor",
          badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
          icon: StethoscopeIcon,
          borderAccent: "group-hover:border-emerald-400",
        };
      case "govt_official":
        return {
          label: "Govt Official",
          badgeClass: "bg-purple-50 text-purple-700 border-purple-200",
          icon: BuildingIcon,
          borderAccent: "group-hover:border-purple-400",
        };
      default:
        return {
          label: cat?.replace(/_/g, " ") || "General",
          badgeClass: "bg-slate-50 text-slate-700 border-slate-200",
          icon: ClipboardIcon,
          borderAccent: "group-hover:border-slate-400",
        };
    }
  };

  // Quick category pills
  const categoriesList = [
    { id: "", label: "All Responses" },
    { id: "family", label: "Family Surveys", icon: HomeIcon },
    { id: "asha", label: "ASHA Workers", icon: ShieldCheckIcon },
    { id: "facility_staff", label: "Facility Staff & Doctors", icon: StethoscopeIcon },
  ];

  return (
    <div className="space-y-6">
      {/* Category Pills & View Switcher */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-white p-2.5 rounded-2xl border border-slate-200 shadow-2xs">
        {/* Category Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {categoriesList.map((cat) => {
            const isActive = filters.category === cat.id;
            const Icon = cat.icon;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setFilters((prev) => ({ ...prev, category: cat.id }));
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl transition-all ${
                  isActive
                    ? "bg-slate-900 text-white shadow-xs"
                    : "bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/70"
                }`}
              >
                {Icon && <Icon className={`w-3.5 h-3.5 ${isActive ? "text-white" : "text-slate-500"}`} />}
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>

        {/* View Mode Toggle: Cards vs Table */}
        <div className="flex items-center gap-1 border border-slate-200 p-0.5 rounded-xl bg-slate-50 shrink-0 self-end sm:self-auto">
          <button
            type="button"
            onClick={() => setViewMode("cards")}
            title="Card Grid View"
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg transition-all ${
              viewMode === "cards"
                ? "bg-white text-emerald-800 shadow-2xs border border-slate-200"
                : "text-slate-500 hover:text-slate-900"
            }`}
          >
            <GridIcon className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Cards</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("table")}
            title="Table View"
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg transition-all ${
              viewMode === "table"
                ? "bg-white text-emerald-800 shadow-2xs border border-slate-200"
                : "text-slate-500 hover:text-slate-900"
            }`}
          >
            <ListIcon className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Table</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <Card className="border-slate-200 shadow-xs">
        <CardContent className="p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-6 gap-2.5 text-xs">
            {/* Search */}
            <div className="md:col-span-2">
              <label className="block text-slate-500 font-medium mb-1">Search Submissions</label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="Search response code, family, or respondent..."
                  value={filters.search}
                  onChange={(e) => {
                    setFilters((prev) => ({ ...prev, search: e.target.value }));
                    setPage(1);
                  }}
                  className="w-full rounded-xl border border-slate-200 p-2 pl-8 text-xs bg-white text-slate-800 focus:outline-emerald-500"
                />
                <SearchIcon className="w-4 h-4 text-slate-400 absolute left-2.5 top-2.5" />
              </div>
            </div>

            {/* Project */}
            <div>
              <label className="block text-slate-500 font-medium mb-1">Project</label>
              <select
                value={filters.projectId}
                onChange={(e) => {
                  setFilters((prev) => ({ ...prev, projectId: e.target.value, surveyRoundId: "" }));
                  setPage(1);
                }}
                className="w-full rounded-xl border border-slate-200 p-2 text-xs bg-white text-slate-800 focus:outline-emerald-500"
              >
                <option value="">All Projects</option>
                {projects.map((p) => (
                  <option key={p.id || p._id} value={p.id || p._id}>{p.name}</option>
                ))}
              </select>
            </div>

            {/* Survey Round */}
            <div>
              <label className="block text-slate-500 font-medium mb-1">Survey Round</label>
              <select
                value={filters.surveyRoundId}
                onChange={(e) => {
                  setFilters((prev) => ({ ...prev, surveyRoundId: e.target.value }));
                  setPage(1);
                }}
                disabled={!filters.projectId}
                className="w-full rounded-xl border border-slate-200 p-2 text-xs bg-white text-slate-800 focus:outline-emerald-500 disabled:bg-slate-50 disabled:text-slate-400"
              >
                <option value="">{filters.projectId ? "All Rounds" : "Select Project"}</option>
                {rounds.map((r) => (
                  <option key={r.id || r._id} value={r.id || r._id}>{r.name}</option>
                ))}
              </select>
            </div>

            {/* Category Dropdown */}
            <div>
              <label className="block text-slate-500 font-medium mb-1">Category</label>
              <select
                value={filters.category}
                onChange={(e) => {
                  setFilters((prev) => ({ ...prev, category: e.target.value }));
                  setPage(1);
                }}
                className="w-full rounded-xl border border-slate-200 p-2 text-xs bg-white text-slate-800 focus:outline-emerald-500"
              >
                <option value="">All Categories</option>
                <option value="family">Family Survey</option>
                <option value="asha">ASHA Worker</option>
                <option value="facility_staff">Facility Staff</option>
                <option value="doctor">Doctor</option>
                <option value="light_touch">Light-Touch</option>
                <option value="govt_official">Govt Official</option>
              </select>
            </div>

            {/* Status */}
            <div>
              <label className="block text-slate-500 font-medium mb-1">Status</label>
              <select
                value={filters.status}
                onChange={(e) => {
                  setFilters((prev) => ({ ...prev, status: e.target.value }));
                  setPage(1);
                }}
                className="w-full rounded-xl border border-slate-200 p-2 text-xs bg-white text-slate-800 focus:outline-emerald-500"
              >
                <option value="">All Statuses</option>
                <option value="submitted">Submitted</option>
                <option value="amended">Amended</option>
                <option value="draft">Draft</option>
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      {error && (
        <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs">
          {error}
        </div>
      )}

      {/* Main Content: Card Grid View or Table View */}
      {viewMode === "cards" ? (
        /* CARD GRID FORMAT */
        <div className="space-y-4">
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3, 4, 5, 6].map((sk) => (
                <div
                  key={sk}
                  className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 animate-pulse shadow-xs"
                >
                  <div className="flex justify-between items-center">
                    <div className="h-5 w-24 bg-slate-200 rounded" />
                    <div className="h-5 w-16 bg-slate-200 rounded" />
                  </div>
                  <div className="h-6 w-3/4 bg-slate-200 rounded" />
                  <div className="h-16 bg-slate-100 rounded-xl" />
                  <div className="h-8 bg-slate-200 rounded-xl" />
                </div>
              ))}
            </div>
          ) : responsesData.items.length === 0 ? (
            <div className="p-12 text-center rounded-2xl border border-dashed border-slate-300 bg-white space-y-2">
              <ClipboardIcon className="w-8 h-8 text-slate-300 mx-auto" />
              <h3 className="text-sm font-bold text-slate-800">No Survey Responses Found</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                No submissions matched the selected filters. Try clearing filters or search terms.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4.5">
              {responsesData.items.map((r) => {
                const catDetails = getCategoryDetails(r.category);
                const CatIcon = catDetails.icon;

                return (
                  <div
                    key={r.id}
                    className="group relative flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs hover:border-emerald-500/70 hover:shadow-md transition-all duration-200"
                  >
                    <div className="space-y-3.5">
                      {/* Card Top: Response Code, Revision & Status */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-mono font-bold bg-slate-100 text-slate-800 border border-slate-200/80">
                            {r.responseCode}
                          </span>
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-50 text-slate-500 border border-slate-200">
                            v{r.revision || 1}
                          </span>
                        </div>
                        <div className="shrink-0">{getStatusBadge(r.status)}</div>
                      </div>

                      {/* Category Badge with Icon */}
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${catDetails.badgeClass}`}
                        >
                          <CatIcon className="w-3.5 h-3.5" />
                          <span>{catDetails.label}</span>
                        </span>
                        {r.respondentType && (
                          <span className="text-[11px] text-slate-400 font-medium truncate">
                            • {r.respondentType}
                          </span>
                        )}
                      </div>

                      {/* Target Name & Catchment / Designation */}
                      <div className="pt-2 border-t border-slate-100/90">
                        {r.family ? (
                          <div>
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                              Household Target
                            </span>
                            <h4 className="text-base font-bold text-slate-900 group-hover:text-emerald-700 transition-colors truncate">
                              {r.family.familyCode}
                            </h4>
                            <p className="text-xs text-slate-600 font-medium truncate mt-0.5">
                              Head: {r.family.householdHeadName}
                            </p>
                          </div>
                        ) : r.stakeholder ? (
                          <div>
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                              Stakeholder
                            </span>
                            <h4 className="text-base font-bold text-slate-900 group-hover:text-emerald-700 transition-colors truncate">
                              {r.stakeholder.fullName}
                            </h4>
                            <p className="text-xs text-slate-600 font-medium truncate mt-0.5">
                              {r.stakeholder.designation || r.respondentType || "Healthcare Personnel"}
                            </p>
                          </div>
                        ) : (
                          <div>
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                              Respondent
                            </span>
                            <h4 className="text-base font-bold text-slate-900 group-hover:text-emerald-700 transition-colors truncate">
                              {r.respondentName || "N/A"}
                            </h4>
                          </div>
                        )}
                      </div>

                      {/* Info Chips Box */}
                      <div className="bg-slate-50/80 rounded-xl p-2.5 border border-slate-100 text-xs space-y-1.5">
                        <div className="flex items-center justify-between text-slate-600">
                          <span className="text-slate-400 text-[11px] font-medium flex items-center gap-1">
                            <UsersIcon className="w-3.5 h-3.5 text-slate-400" />
                            Field Officer:
                          </span>
                          <span className="font-semibold text-slate-800 truncate max-w-[140px]">
                            {r.fieldWorker?.name || "Unassigned"}
                          </span>
                        </div>

                        <div className="flex items-center justify-between text-slate-600">
                          <span className="text-slate-400 text-[11px] font-medium flex items-center gap-1">
                            <CheckCircleIcon className="w-3.5 h-3.5 text-emerald-600" />
                            Questions Logged:
                          </span>
                          <span className="font-semibold text-slate-800 font-mono">
                            {r.answers?.length || 0} Answers
                          </span>
                        </div>

                        {/* Linked Assignment or Task */}
                        {(r.assignment || r.stakeholderTask) && (
                          <div className="flex items-center justify-between text-slate-600 pt-1 border-t border-slate-200/50">
                            <span className="text-slate-400 text-[11px] font-medium flex items-center gap-1">
                              <ClipboardIcon className="w-3.5 h-3.5 text-blue-500" />
                              Task Code:
                            </span>
                            <span className="font-mono text-[11px] font-semibold text-slate-700 bg-white px-1.5 py-0.5 rounded border border-slate-200">
                              {r.assignment?.assignmentCode || r.stakeholderTask?.taskCode}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Card Footer: Timestamp & Inspection Button */}
                    <div className="pt-3.5 mt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1 text-[11px] text-slate-500">
                        <CalendarIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>
                          {r.submittedAt
                            ? new Date(r.submittedAt).toLocaleDateString("en-US", {
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                              })
                            : "Draft"}
                        </span>
                      </div>

                      <Link
                        href={`/admin/survey-responses/${r.id}`}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl bg-emerald-50 text-emerald-800 hover:bg-emerald-600 hover:text-white border border-emerald-200/80 hover:border-emerald-600 transition-all shadow-2xs group-hover:bg-emerald-600 group-hover:text-white"
                      >
                        <span>Inspect</span>
                        <ArrowRightIcon className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* TABLE VIEW (ALTERNATIVE MODE) */
        <Card className="border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-semibold uppercase text-[10px] tracking-wider">
                  <th className="py-3 px-4">Response Code</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-4">Respondent / Target</th>
                  <th className="py-3 px-3">Field Worker</th>
                  <th className="py-3 px-3 text-center">Status</th>
                  <th className="py-3 px-3 text-center">Rev</th>
                  <th className="py-3 px-4">Submitted At</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan="8" className="py-10 text-center text-slate-400">
                      Loading survey submissions...
                    </td>
                  </tr>
                ) : responsesData.items.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="py-10 text-center text-slate-400">
                      No survey responses found matching criteria.
                    </td>
                  </tr>
                ) : (
                  responsesData.items.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                        {r.responseCode}
                      </td>
                      <td className="py-3 px-3">
                        <span className="capitalize font-medium text-slate-700">
                          {r.category?.replace(/_/g, " ")}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {r.family ? (
                          <div>
                            <span className="font-semibold text-slate-900">{r.family.familyCode}</span>
                            <span className="text-[11px] text-slate-500 block">
                              Head: {r.family.householdHeadName}
                            </span>
                          </div>
                        ) : r.stakeholder ? (
                          <div>
                            <span className="font-semibold text-slate-900">{r.stakeholder.fullName}</span>
                            <span className="text-[11px] text-slate-500 block">
                              {r.stakeholder.designation || r.stakeholder.stakeholderType}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400">{r.respondentName || "N/A"}</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-600">
                        {r.fieldWorker?.name || "N/A"}
                      </td>
                      <td className="py-3 px-3 text-center">
                        {getStatusBadge(r.status)}
                      </td>
                      <td className="py-3 px-3 text-center font-mono font-bold text-slate-700">
                        v{r.revision || 1}
                      </td>
                      <td className="py-3 px-4 text-slate-500 text-[11px]">
                        {r.submittedAt ? new Date(r.submittedAt).toLocaleString() : "Not submitted"}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Link
                          href={`/admin/survey-responses/${r.id}`}
                          className="inline-flex items-center px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-emerald-50 text-emerald-800 hover:bg-emerald-100 transition-colors"
                        >
                          Inspect →
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Pagination */}
      {responsesData.pagination.totalPages > 1 && (
        <div className="flex items-center justify-between px-4 py-3 bg-white rounded-2xl border border-slate-200 text-xs text-slate-600 shadow-2xs">
          <div>
            Showing page {responsesData.pagination.page} of {responsesData.pagination.totalPages} ({responsesData.pagination.total} total submissions)
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="text-xs rounded-xl"
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= responsesData.pagination.totalPages || loading}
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
