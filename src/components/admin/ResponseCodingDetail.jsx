"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import {
  AlertCircleIcon,
  StarIcon,
  EyeIcon,
  EyeOffIcon,
  ArrowRightIcon,
} from "@/components/common/Icons";

const SCALE_OPTIONS = [
  {
    key: "no_change",
    label: "No change",
    dotClass: "bg-stone-400 border-stone-500 ring-4 ring-stone-200/80 scale-110",
    idleClass: "bg-stone-300/80 hover:bg-stone-400/90 border-stone-300",
    badgeClass: "bg-stone-500 text-white",
  },
  {
    key: "mixed",
    label: "Mixed",
    dotClass: "bg-amber-500 border-amber-600 ring-4 ring-amber-200/80 scale-110",
    idleClass: "bg-amber-200/90 hover:bg-amber-400 border-amber-200",
    badgeClass: "bg-amber-500 text-white",
  },
  {
    key: "clear_change",
    label: "Clear change",
    dotClass: "bg-emerald-600 border-emerald-700 ring-4 ring-emerald-200/80 scale-110",
    idleClass: "bg-emerald-200/90 hover:bg-emerald-500 border-emerald-200",
    badgeClass: "bg-emerald-600 text-white",
  },
];

const BADGE_LABELS = {
  no_change: { label: "No change", cls: "bg-stone-500 text-white" },
  mixed: { label: "Mixed", cls: "bg-amber-500 text-white" },
  clear_change: { label: "Clear change", cls: "bg-emerald-600 text-white" },
  not_applicable: { label: "N/A / No data", cls: "bg-slate-600 text-white" },
};

function formatDateShort(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? "—" : d.toISOString().slice(0, 10);
}

export default function ResponseCodingDetail({ responseId }) {
  const [item, setItem] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revealSensitive, setRevealSensitive] = useState(false);

  // Track which questionCode is currently saving
  const [savingCodes, setSavingCodes] = useState({});
  // Track which questionCode has its Potential answers guide open
  const [openGuides, setOpenGuides] = useState({});

  const loadDetail = useCallback(
    async (reveal = false) => {
      try {
        const q = reveal ? "?revealSensitive=true" : "";
        const res = await fetch(`/api/admin/response-coding/${responseId}${q}`);
        const json = await res.json();
        if (res.ok && json.success && json.item) {
          setItem(json.item);
          setError("");
        } else {
          setError(json.error || "Failed to load interview review.");
        }
      } catch (err) {
        console.error("Load interview review error:", err);
        setError("Network error while loading interview review.");
      } finally {
        setLoading(false);
      }
    },
    [responseId]
  );

  useEffect(() => {
    let active = true;
    const q = revealSensitive ? "?revealSensitive=true" : "";

    fetch(`/api/admin/response-coding/${responseId}${q}`)
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (!active) return;
        if (ok && json.success && json.item) {
          setItem(json.item);
          setError("");
        } else {
          setError(json.error || "Failed to load interview review.");
        }
      })
      .catch((err) => {
        if (!active) return;
        console.error("Load interview review error:", err);
        setError("Network error while loading interview review.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [responseId, revealSensitive]);

  const handleTogglePii = () => {
    if (revealSensitive) {
      setRevealSensitive(false);
    } else if (
      confirm(
        "Revealing unmasked household head names will be recorded in the administrative audit trail. Continue?"
      )
    ) {
      setRevealSensitive(true);
    }
  };

  /**
   * Instant-save handler when clicking any dot on the 3-dot scale or N/A / No data.
   */
  const handleDotClick = async (questionCode, nextClassification) => {
    if (!item) return;

    const previousItem = item;

    // Optimistic immediate UI update
    const nowIso = new Date().toISOString();
    setItem((prev) => {
      if (!prev) return prev;
      const updatedQuestions = prev.questions.map((q) =>
        q.questionCode === questionCode
          ? {
              ...q,
              classification: nextClassification,
              codedAt: nowIso,
              codedByName: q.codedByName || "Saving...",
            }
          : q
      );
      const codedCount = updatedQuestions.filter((q) => Boolean(q.classification)).length;
      return {
        ...prev,
        questions: updatedQuestions,
        progress: {
          codedCount,
          totalCount: updatedQuestions.length,
          isComplete: updatedQuestions.length > 0 && codedCount >= updatedQuestions.length,
        },
      };
    });

    setSavingCodes((prev) => ({ ...prev, [questionCode]: true }));
    setError("");

    try {
      const res = await fetch(`/api/admin/response-coding/${responseId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionCode,
          classification: nextClassification,
        }),
      });

      const json = await res.json();
      if (res.ok && json.success && json.coding) {
        setItem((prev) => {
          if (!prev) return prev;
          const updatedQuestions = prev.questions.map((q) =>
            q.questionCode === questionCode
              ? {
                  ...q,
                  classification: json.coding.classification,
                  codedByName: json.coding.codedByName,
                  codedAt: json.coding.codedAt,
                }
              : q
          );
          const codedCount = updatedQuestions.filter((q) => Boolean(q.classification)).length;
          return {
            ...prev,
            questions: updatedQuestions,
            progress: {
              codedCount,
              totalCount: updatedQuestions.length,
              isComplete: updatedQuestions.length > 0 && codedCount >= updatedQuestions.length,
            },
          };
        });
      } else {
        setItem(previousItem);
        setError(json.error || "Failed to save review selection.");
      }
    } catch (err) {
      console.error("Save review error:", err);
      setItem(previousItem);
      setError("Network error while saving review selection.");
    } finally {
      setSavingCodes((prev) => ({ ...prev, [questionCode]: false }));
    }
  };

  /**
   * Instant-save handler for starring/unstarring a public quote.
   */
  const handleToggleStar = async (questionCode, currentStarred) => {
    if (!item) return;
    const nextStarred = !currentStarred;
    const previousItem = item;

    setItem((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        questions: prev.questions.map((q) =>
          q.questionCode === questionCode ? { ...q, starred: nextStarred } : q
        ),
      };
    });

    try {
      const res = await fetch(`/api/admin/response-coding/${responseId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionCode,
          starred: nextStarred,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        setItem(previousItem);
        setError(json.error || "Failed to update quote star.");
      }
    } catch (err) {
      console.error("Star toggle error:", err);
      setItem(previousItem);
      setError("Network error while starring quote.");
    }
  };

  if (loading && !item) {
    return (
      <Card className="border-slate-200">
        <CardContent className="p-12 text-center text-xs text-slate-500">
          Loading interview questions for review...
        </CardContent>
      </Card>
    );
  }

  if (!item) {
    return (
      <div className="p-6 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs">
        {error || "Interview not found."}
      </div>
    );
  }

  const { progress } = item;

  return (
    <div className="space-y-5">
      {/* Top Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/admin/survey-responses/coding"
          className="text-xs font-semibold text-slate-600 hover:text-emerald-700 transition-colors"
        >
          ← Back to Interview Reviews
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {item.category === "family" && (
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
          )}

          <Link
            href={
              item.familyId
                ? `/admin/survey-responses/review?familyId=${item.familyId}`
                : "/admin/survey-responses/review"
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition-colors"
          >
            <span>Verification Review</span>
            <ArrowRightIcon className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Interview Header (matches Screenshot 2) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {item.interviewTitle}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {item.roundName || item.roundCode} · {item.categoryLabel} · {item.designationOrCode} ·{" "}
            {item.mode} · {formatDateShort(item.interviewDate)}
          </p>
        </div>

        <div
          className={`inline-flex items-center px-4 py-2 rounded-xl text-xs font-semibold border shrink-0 ${
            progress.isComplete
              ? "bg-emerald-700/85 text-white border-emerald-700"
              : progress.codedCount > 0
              ? "bg-amber-50 text-amber-800 border-amber-200"
              : "bg-stone-100 text-stone-700 border-stone-200"
          }`}
        >
          {progress.isComplete
            ? `Review complete (${progress.codedCount}/${progress.totalCount})`
            : progress.codedCount > 0
            ? `Review in progress (${progress.codedCount}/${progress.totalCount})`
            : `Not started (${progress.codedCount}/${progress.totalCount})`}
        </div>
      </div>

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

      {/* 4-Column Metadata Strip (matches Screenshot 2) */}
      <Card className="border-slate-200/90 shadow-2xs">
        <CardContent className="p-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <span className="block text-[11px] text-slate-400 font-medium">Facility</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">
                {item.facilityName}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-400 font-medium">Village</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">
                {item.villageName}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-400 font-medium">ASHA</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">
                {item.ashaName}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-400 font-medium">Enumerator</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">
                {item.enumeratorName}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Question Coding Cards (matches Screenshots 2 & 3) */}
      <div className="space-y-4">
        {item.questions.map((q) => {
          const isSaving = Boolean(savingCodes[q.questionCode]);
          const isGuideOpen = Boolean(openGuides[q.questionCode]);
          const activeMeta = q.classification ? BADGE_LABELS[q.classification] : null;

          return (
            <Card
              key={q.questionCode}
              className="border-slate-200/90 shadow-2xs overflow-hidden"
            >
              <CardContent className="p-5 space-y-4">
                {/* Header: Code + Indicator Pill + Star Quote Toggle */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-800">
                      {q.questionCode}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/80">
                      {q.indicator}
                    </span>
                    {isSaving && (
                      <span className="text-[11px] text-slate-400 italic">Saving...</span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleStar(q.questionCode, q.starred)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer ${
                      q.starred
                        ? "bg-amber-50 border-amber-300 text-amber-800"
                        : "bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                    }`}
                  >
                    <StarIcon className="w-3.5 h-3.5" filled={q.starred} />
                    <span>{q.starred ? "Starred for public" : "Star quote for public"}</span>
                  </button>
                </div>

                {/* Question Prompt */}
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-slate-900 leading-snug">
                    {q.questionTextEn}
                  </h3>
                  {q.questionTextTe && (
                    <p className="text-xs text-slate-500">{q.questionTextTe}</p>
                  )}
                </div>

                {/* Verbatim Respondent Quote Box */}
                <div className="rounded-xl bg-stone-50/90 border border-stone-200/70 px-4 py-3 text-xs text-slate-700 leading-relaxed">
                  <span className="font-semibold text-slate-800">
                    {q.respondentLabel}:{" "}
                  </span>
                  {q.answerText ? (
                    <span>{q.answerText}</span>
                  ) : (
                    <span className="text-slate-400 italic">No answer recorded.</span>
                  )}
                  {q.answerNotes && (
                    <div className="mt-1 text-[11px] text-slate-500">
                      Notes: {q.answerNotes}
                    </div>
                  )}
                </div>

                {/* Divider */}
                <div className="border-t border-slate-100 pt-3 space-y-3">
                  {/* 3-Dot Classification Scale + N/A / No data Pill */}
                  <div className="flex flex-wrap items-center gap-6">
                    <div className="relative flex items-center justify-between w-64 px-3">
                      {/* Horizontal Connecting Line */}
                      <div className="absolute left-7 right-7 top-4 h-1 bg-stone-200 rounded-full pointer-events-none" />

                      {SCALE_OPTIONS.map((opt) => {
                        const isSelected = q.classification === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => handleDotClick(q.questionCode, opt.key)}
                            aria-pressed={isSelected}
                            className="relative z-10 flex flex-col items-center gap-1.5 group cursor-pointer focus:outline-none"
                          >
                            <span
                              className={`w-8 h-8 rounded-full border transition-all duration-150 ${
                                isSelected ? opt.dotClass : opt.idleClass
                              }`}
                            />
                            <span
                              className={`text-[11px] transition-colors ${
                                isSelected
                                  ? "font-bold text-slate-900"
                                  : "font-medium text-slate-600 group-hover:text-slate-900"
                              }`}
                            >
                              {opt.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDotClick(q.questionCode, "not_applicable")}
                      aria-pressed={q.classification === "not_applicable"}
                      className={`px-4 py-2 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                        q.classification === "not_applicable"
                          ? "bg-slate-700 text-white border-slate-700 ring-4 ring-slate-200"
                          : "bg-white text-slate-800 border-stone-300 hover:bg-stone-50"
                      }`}
                    >
                      N/A / No data
                    </button>
                  </div>

                  {/* Active Saved Classification & Timestamp Line */}
                  {activeMeta && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-md font-semibold ${activeMeta.cls}`}
                      >
                        {activeMeta.label}
                      </span>
                      <span className="text-slate-500">
                        {q.codedByName ? `by ${q.codedByName}` : ""}
                        {q.codedAt ? ` · ${new Date(q.codedAt).toLocaleString()}` : ""}
                      </span>
                    </div>
                  )}

                  {/* Collapsible Potential Answers (from the guide) */}
                  <div className="rounded-xl bg-emerald-50/50 border border-emerald-100 overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenGuides((prev) => ({
                          ...prev,
                          [q.questionCode]: !isGuideOpen,
                        }))
                      }
                      className="w-full px-3.5 py-2 flex items-center gap-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 transition-colors cursor-pointer text-left"
                    >
                      <span
                        className={`text-[10px] transition-transform ${
                          isGuideOpen ? "rotate-90" : ""
                        }`}
                      >
                        ▶
                      </span>
                      <span>Potential answers (from the guide)</span>
                    </button>

                    {isGuideOpen && q.guideHints && (
                      <div className="px-4 pb-3 pt-1 border-t border-emerald-100/80 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                        <div className="bg-white rounded-lg p-2 border border-emerald-200/70">
                          <span className="font-bold text-emerald-700 block">Clear change</span>
                          <span className="text-slate-600">{q.guideHints.clear_change}</span>
                        </div>
                        <div className="bg-white rounded-lg p-2 border border-amber-200/70">
                          <span className="font-bold text-amber-700 block">Mixed</span>
                          <span className="text-slate-600">{q.guideHints.mixed}</span>
                        </div>
                        <div className="bg-white rounded-lg p-2 border border-stone-200/80">
                          <span className="font-bold text-stone-700 block">No change</span>
                          <span className="text-slate-600">{q.guideHints.no_change}</span>
                        </div>
                        <div className="bg-white rounded-lg p-2 border border-slate-200">
                          <span className="font-bold text-slate-700 block">N/A / No data</span>
                          <span className="text-slate-600">{q.guideHints.not_applicable}</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
