/**
 * Dynamic Indicator Triangulation & Verification Utilities
 *
 * Dynamically derives triangulated indicators from Question Bank records
 * (Family, ASHA, Facility Staff), parses response classifications, aggregates
 * facility staff evidence, and computes deterministic automatic verification
 * statuses.
 */

export const CLASSIFICATION_META = {
  clear_change: {
    key: "clear_change",
    label: "Clear change",
    tone: "emerald",
  },
  mixed: {
    key: "mixed",
    label: "Mixed",
    tone: "amber",
  },
  no_change: {
    key: "no_change",
    label: "No change",
    tone: "stone",
  },
  not_applicable: {
    key: "not_applicable",
    label: "N/A",
    tone: "slate",
  },
  unclassified: {
    key: "unclassified",
    label: "Not reviewed",
    tone: "slate",
  },
  missing: {
    key: "missing",
    label: "Missing",
    tone: "muted",
  },
};

export const VERIFICATION_STATUS_OPTIONS = [
  {
    key: "verified",
    label: "Verified",
    description: "All 3 evidence sources (Family, ASHA, Facility) align consistently.",
  },
  {
    key: "partially_verified",
    label: "Partially verified",
    description: "Partial agreement across sources or one perspective is mixed/missing.",
  },
  {
    key: "reported_only",
    label: "Reported only",
    description: "Only the Family response is available; corroborating interviews missing.",
  },
  {
    key: "conflicting",
    label: "Conflicting",
    description: "Direct contradiction between sources (e.g. Clear change vs. No change).",
  },
  {
    key: "missing_insufficient",
    label: "Missing / insufficient",
    description: "Insufficient data across Family and stakeholder responses to verify.",
  },
];

export const VERIFICATION_STATUS_LABELS = Object.fromEntries(
  VERIFICATION_STATUS_OPTIONS.map((opt) => [opt.key, opt.label])
);

const DIRECTIONAL_CLASSIFICATIONS = new Set(["clear_change", "mixed", "no_change"]);
const TRIANGULATION_CATEGORIES = new Set(["family", "asha", "facility_staff", "light_touch", "doctor", "govt_official"]);

/**
 * Extracts canonical indicator code & display label from a Question record.
 */
export function parseQuestionIndicator(question) {
  const rawIndicator = String(question?.indicator || "").trim();
  const rawCode = String(question?.code || "").trim().toUpperCase();

  // Pattern like "C1 · Cost & financial burden" or "C1 - Cost..." or "C1: Cost..."
  const sepMatch = rawIndicator.match(/^([A-Z0-9_-]+)\s*[·:\-–—]\s*(.+)$/i);
  if (sepMatch) {
    return {
      code: sepMatch[1].trim().toUpperCase(),
      label: sepMatch[2].trim(),
      hasExplicitPrefix: true,
    };
  }

  // Fallback to prefix stripping from question code (e.g., F-C1 -> C1, A-C2 -> C2, G-C3 -> C3)
  const qPrefixMatch = rawCode.match(/^(?:F|A|G|L|D)[-_]([A-Z0-9_-]+)$/i);
  if (qPrefixMatch) {
    const derivedCode = qPrefixMatch[1].toUpperCase();
    return {
      code: derivedCode,
      label: rawIndicator || derivedCode,
      hasExplicitPrefix: false,
    };
  }

  if (rawIndicator) {
    const normCode = rawIndicator
      .toUpperCase()
      .replace(/[^A-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 30);
    return {
      code: normCode || rawCode,
      label: rawIndicator,
      hasExplicitPrefix: false,
    };
  }

  return {
    code: rawCode,
    label: rawCode,
    hasExplicitPrefix: false,
  };
}

function compareIndicatorCodes(a, b) {
  return String(a.code).localeCompare(String(b.code), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

/**
 * Dynamically builds triangulated indicator definitions from Question Bank documents
 * (with graceful fallback to SurveyResponse answers if Question Bank metadata is absent).
 */
export function deriveIndicatorsFromQuestions(questions = [], responses = []) {
  const byCode = new Map();

  for (const q of questions) {
    if (!q || q.status === "archived") continue;
    if (!TRIANGULATION_CATEGORIES.has(q.category)) continue;

    const { code, label, hasExplicitPrefix } = parseQuestionIndicator(q);
    if (!code) continue;

    if (!byCode.has(code)) {
      byCode.set(code, {
        code,
        label,
        hasExplicitLabel: hasExplicitPrefix,
        fallbackText: q.category === "family" && q.text?.en ? q.text.en : "",
        isCoded: Boolean(q.isCoded),
        categories: new Set(),
        familyCode: null,
        ashaCode: null,
        facilityCode: null,
        lightTouchCode: null,
        doctorCode: null,
        govtOfficialCode: null,
      });
    }

    const entry = byCode.get(code);
    entry.categories.add(q.category);
    if (q.isCoded) entry.isCoded = true;
    if (q.category === "family" && q.text?.en && !entry.fallbackText) {
      entry.fallbackText = q.text.en;
    }

    // Prefer explicit "C1 · Specific Label" over generic category-level labels,
    // and prefer family label over ASHA/staff generic labels.
    if (hasExplicitPrefix && label) {
      entry.label = label;
      entry.hasExplicitLabel = true;
    } else if (!entry.hasExplicitLabel && label) {
      if (!entry.label || entry.label === entry.code || q.category === "family") {
        entry.label = label;
      }
    }

    const qCode = String(q.code || "").trim().toUpperCase();
    if (q.category === "family" && !entry.familyCode) entry.familyCode = qCode;
    if (q.category === "asha" && !entry.ashaCode) entry.ashaCode = qCode;
    if (q.category === "facility_staff" && !entry.facilityCode) entry.facilityCode = qCode;
    if (q.category === "light_touch" && !entry.lightTouchCode) entry.lightTouchCode = qCode;
    if (q.category === "doctor" && !entry.doctorCode) entry.doctorCode = qCode;
    if (q.category === "govt_official" && !entry.govtOfficialCode) entry.govtOfficialCode = qCode;
  }

  // Keep indicators that span multiple triangulation categories or are explicitly coded
  let indicators = Array.from(byCode.values())
    .filter((entry) => entry.categories.size >= 2 || entry.isCoded)
    .map(({ categories, hasExplicitLabel, fallbackText, ...rest }) => {
      // If multiple indicators share the same generic label (no explicit "C1 · ..." prefix),
      // use concise family question text when available so rows stay distinct.
      let finalLabel = rest.label;
      if (!hasExplicitLabel && fallbackText) {
        const cleanSnippet = fallbackText.split(/[?.—]/)[0].trim();
        if (cleanSnippet && cleanSnippet.length <= 65) {
          finalLabel = cleanSnippet;
        }
      }
      return {
        ...rest,
        label: finalLabel,
        categoryCount: categories.size,
      };
    });

  // Fallback: derive from response answers if Question Bank produced no triangulated indicators
  if (indicators.length === 0 && Array.isArray(responses) && responses.length > 0) {
    const respMap = new Map();
    for (const resp of responses) {
      if (!TRIANGULATION_CATEGORIES.has(resp?.category)) continue;
      for (const ans of resp.answers || []) {
        const qCode = String(ans.questionCode || "").trim().toUpperCase();
        const match = qCode.match(/^(?:F|A|G|L|D|GO)[-_]([A-Z0-9_-]+)$/);
        if (!match) continue;
        const indCode = match[1];
        if (!respMap.has(indCode)) {
          respMap.set(indCode, {
            code: indCode,
            label: ans.questionTextSnapshot?.en
              ? `${indCode} (${ans.questionTextSnapshot.en.slice(0, 48)}${
                  ans.questionTextSnapshot.en.length > 48 ? "…" : ""
                })`
              : indCode,
            isCoded: true,
            categories: new Set(),
            familyCode: null,
            ashaCode: null,
            facilityCode: null,
            lightTouchCode: null,
            doctorCode: null,
            govtOfficialCode: null,
          });
        }
        const entry = respMap.get(indCode);
        entry.categories.add(resp.category);
        if (resp.category === "family") entry.familyCode = qCode;
        if (resp.category === "asha") entry.ashaCode = qCode;
        if (resp.category === "facility_staff") entry.facilityCode = qCode;
        if (resp.category === "light_touch") entry.lightTouchCode = qCode;
        if (resp.category === "doctor") entry.doctorCode = qCode;
        if (resp.category === "govt_official") entry.govtOfficialCode = qCode;
      }
    }
    indicators = Array.from(respMap.values())
      .filter((entry) => entry.categories.size >= 2)
      .map(({ categories, ...rest }) => ({
        ...rest,
        categoryCount: categories.size,
      }));
  }

  return indicators.sort(compareIndicatorCodes);
}

/**
 * Extracts classification + narrative from a stored answer value.
 * Handles imported strings like "Clear change — <narrative> (Notes: <notes>)"
 * as well as structured objects or plain text responses.
 */
export function parseAnswerClassification(rawValue) {
  if (rawValue === null || rawValue === undefined) {
    return { classification: "missing", label: "Missing", narrative: "", notes: "" };
  }

  if (typeof rawValue === "object" && !Array.isArray(rawValue)) {
    const cls = normalizeClassificationToken(rawValue.classification || rawValue.status || "");
    const narrative = String(rawValue.narrative || rawValue.text || rawValue.value || "").trim();
    const notes = String(rawValue.notes || "").trim();
    const finalCls = cls || (narrative ? "unclassified" : "missing");
    return {
      classification: finalCls,
      label: CLASSIFICATION_META[finalCls]?.label || "Unclassified",
      narrative,
      notes,
    };
  }

  const text = Array.isArray(rawValue)
    ? rawValue.join(", ").trim()
    : String(rawValue).trim();

  if (!text) {
    return { classification: "missing", label: "Missing", narrative: "", notes: "" };
  }

  let mainText = text;
  let notes = "";
  const notesMatch = mainText.match(/\s*\(Notes:\s*([\s\S]+?)\)\s*$/i);
  if (notesMatch) {
    notes = notesMatch[1].trim();
    mainText = mainText.slice(0, notesMatch.index).trim();
  }

  const dashSplit = mainText.match(/^([^—\-\n]+?)\s*(?:—|--|-)\s*([\s\S]+)$/);
  if (dashSplit) {
    const token = normalizeClassificationToken(dashSplit[1]);
    if (token) {
      return {
        classification: token,
        label: CLASSIFICATION_META[token].label,
        narrative: dashSplit[2].trim(),
        notes,
      };
    }
  }

  const exactToken = normalizeClassificationToken(mainText);
  if (exactToken) {
    return {
      classification: exactToken,
      label: CLASSIFICATION_META[exactToken].label,
      narrative: "",
      notes,
    };
  }

  const prefixMatch = mainText.match(
    /^(clear change|no change|mixed|some change|partial change|not applicable\s*\/?\s*unable to assess(?:\s*\(n\/a\))?|unable to assess|n\/a)\b[:\s-]*(.*)$/i
  );
  if (prefixMatch) {
    const token = normalizeClassificationToken(prefixMatch[1]);
    if (token) {
      return {
        classification: token,
        label: CLASSIFICATION_META[token].label,
        narrative: (prefixMatch[2] || "").trim(),
        notes,
      };
    }
  }

  return {
    classification: "unclassified",
    label: "Unclassified",
    narrative: mainText,
    notes,
  };
}

export function normalizeClassificationToken(raw) {
  if (!raw) return null;
  const norm = String(raw).trim().toLowerCase().replace(/\s+/g, " ");
  if (norm === "clear change" || norm === "clear_change") return "clear_change";
  if (norm === "mixed" || norm === "some change" || norm === "partial change") return "mixed";
  if (norm === "no change" || norm === "no_change") return "no_change";
  if (
    norm === "n/a" ||
    norm === "na" ||
    norm === "not applicable" ||
    norm === "unable to assess" ||
    norm.startsWith("not applicable / unable to assess") ||
    norm === "not_applicable"
  ) {
    return "not_applicable";
  }
  return null;
}

/**
 * Aggregates multiple facility staff responses for one indicator at a facility.
 */
export function aggregateFacilityClassifications(staffEntries = []) {
  if (!Array.isArray(staffEntries) || staffEntries.length === 0) {
    return {
      classification: "missing",
      label: "Missing",
      staffCount: 0,
      totalResponses: 0,
      breakdown: { clear_change: 0, mixed: 0, no_change: 0, not_applicable: 0, unclassified: 0, missing: 0 },
    };
  }

  const breakdown = {
    clear_change: 0,
    mixed: 0,
    no_change: 0,
    not_applicable: 0,
    unclassified: 0,
    missing: 0,
  };

  const directionalValues = [];

  for (const entry of staffEntries) {
    const cls = entry.classification || "missing";
    if (breakdown[cls] !== undefined) {
      breakdown[cls] += 1;
    }
    if (DIRECTIONAL_CLASSIFICATIONS.has(cls)) {
      directionalValues.push(cls);
    }
  }

  if (directionalValues.length === 0) {
    if (breakdown.unclassified > 0) {
      return {
        classification: "unclassified",
        label: "Unclassified",
        staffCount: staffEntries.length,
        totalResponses: staffEntries.length,
        breakdown,
      };
    }
    if (breakdown.not_applicable > 0) {
      return {
        classification: "not_applicable",
        label: "N/A",
        staffCount: staffEntries.length,
        totalResponses: staffEntries.length,
        breakdown,
      };
    }
    return {
      classification: "missing",
      label: "Missing",
      staffCount: 0,
      totalResponses: staffEntries.length,
      breakdown,
    };
  }

  const uniqueDirectional = new Set(directionalValues);
  let aggregated = "mixed";
  if (uniqueDirectional.size === 1) {
    aggregated = directionalValues[0];
  }

  return {
    classification: aggregated,
    label: CLASSIFICATION_META[aggregated].label,
    staffCount: directionalValues.length,
    totalResponses: staffEntries.length,
    breakdown,
  };
}

/**
 * Computes deterministic automatic triangulation status from Family, ASHA, and Facility classifications.
 */
export function computeAutomaticVerificationStatus(familyCls, ashaCls, facilityCls) {
  const sources = [familyCls, ashaCls, facilityCls];
  const present = sources.filter((c) => DIRECTIONAL_CLASSIFICATIONS.has(c));

  if (present.length === 0) {
    return "missing_insufficient";
  }

  if (present.length === 1) {
    return DIRECTIONAL_CLASSIFICATIONS.has(familyCls)
      ? "reported_only"
      : "missing_insufficient";
  }

  const hasClear = present.includes("clear_change");
  const hasNo = present.includes("no_change");

  if (present.length === 2) {
    if (hasClear && hasNo) return "conflicting";
    return "partially_verified";
  }

  const unique = new Set(present);
  if (unique.size === 1) {
    return "verified";
  }
  if (hasClear && hasNo) {
    return "conflicting";
  }
  return "partially_verified";
}
