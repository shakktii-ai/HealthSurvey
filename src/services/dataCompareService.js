import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import SurveyResponse from "@/models/SurveyResponse";
import Family from "@/models/Family";
import Stakeholder from "@/models/Stakeholder";
import Facility from "@/models/Facility";
import Village from "@/models/Village";
import DoctorInterview from "@/models/DoctorInterview";
import { parseAnswerClassification } from "@/utils/triangulation";

const CSV_DATASETS = [
  {
    key: "villager",
    title: "Villager / Family Interviews",
    fileName: "Villager Interview.csv",
    category: "family",
    description: "Household beneficiary interviews (B1 episode context + F-C1 to F-C9 indicators)",
  },
  {
    key: "chw",
    title: "Community Health Worker (ASHA) Interviews",
    fileName: "Community Health Worker Interview.csv",
    category: "asha",
    description: "CHW / ASHA outreach interviews (A-C1 to A-C9 indicators)",
  },
  {
    key: "facility",
    title: "Government Health Facility Stakeholder Interviews",
    fileName: "Medical Drone Delivery Project \u2013 Government Health Facility Stakeholder Interview.csv",
    category: "facility_staff",
    description: "Facility staff & Medical Officer interviews (G-C1 to G-C9 indicators + linked Doctor Interviews)",
  },
];

/**
 * RFC-4180 compatible CSV parser supporting quoted strings, escaped quotes, and multiline cells.
 */
export function parseCsvContent(content) {
  const cleanContent = String(content || "").replace(/^\uFEFF/, "");
  const lines = [];
  let row = [];
  let inQuotes = false;
  let current = "";

  for (let i = 0; i < cleanContent.length; i++) {
    const char = cleanContent[i];
    const next = cleanContent[i + 1];

    if (char === '"') {
      if (inQuotes && next === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      row.push(current.trim());
      current = "";
    } else if ((char === "\r" || char === "\n") && !inQuotes) {
      if (char === "\r" && next === "\n") i++;
      row.push(current.trim());
      if (row.some((c) => c.length > 0)) {
        lines.push(row);
      }
      row = [];
      current = "";
    } else {
      current += char;
    }
  }

  if (current || row.length > 0) {
    row.push(current.trim());
    if (row.some((c) => c.length > 0)) {
      lines.push(row);
    }
  }

  return lines;
}

function normalizeWs(val) {
  return String(val || "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeKey(val) {
  return String(val || "")
    .toLowerCase()
    .replace(/[.\-_/(),]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseCsvDateToIsoDay(str) {
  if (!str) return "";
  const s = str.trim();
  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, "0");
    const month = dmyMatch[2].padStart(2, "0");
    const year = dmyMatch[3];
    return `${year}-${month}-${day}`;
  }
  const ymdMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (ymdMatch) {
    const year = ymdMatch[1];
    const month = ymdMatch[2].padStart(2, "0");
    const day = ymdMatch[3].padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

function formatDbDateDay(dateVal) {
  if (!dateVal) return "";
  const d = new Date(dateVal);
  return isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

function buildExpectedAnswerValue(narrative, classification, notes) {
  let fullVal = narrative || "";
  if (classification && classification !== narrative) {
    fullVal = classification + (narrative ? ` \u2014 ${narrative}` : "");
  }
  if (notes && notes !== narrative && notes !== classification) {
    fullVal += ` (Notes: ${notes})`;
  }
  return fullVal.trim();
}

function facilityMatches(dbFacilityName, csvFacilityStr) {
  const dbClean = String(dbFacilityName || "").toUpperCase().trim();
  const csvClean = String(csvFacilityStr || "").toUpperCase().trim();
  if (!dbClean || !csvClean || csvClean === "OTHER") return false;
  if (dbClean === csvClean) return true;

  const aliases = [
    "GANNELA",
    "BHEEMAVARAM",
    "RUDAKOTA",
    "TAJANGI",
    "LOTHUGEDDA",
    "LAMBASINGI",
    "JERRILA",
    "ARAKU",
    "CHINTAPALLE",
    "MUNCHINGIPUT",
  ];
  for (const token of aliases) {
    if (csvClean.includes(token) && dbClean.includes(token)) return true;
  }
  if (
    (csvClean.includes("EDULAPALAM") || csvClean.includes("EEDULAPALEM")) &&
    (dbClean.includes("EDULAPALAM") || dbClean.includes("EEDULAPALEM"))
  ) {
    return true;
  }
  return dbClean.includes(csvClean) || csvClean.includes(dbClean);
}

function compareQuestionField({ questionCode, csvNarrative, csvClassification, csvNotes, expectedValue, dbAns, dbCoding }) {
  const dbRawValue = dbAns?.value !== undefined && dbAns?.value !== null ? String(dbAns.value).trim() : "";
  const parsedDb = dbRawValue ? parseAnswerClassification(dbRawValue) : null;

  const expectedNorm = normalizeWs(expectedValue);
  const dbNorm = normalizeWs(dbRawValue);

  let status = "exact_match";
  let note = "Stored answer matches CSV text";

  if (!expectedNorm && !dbNorm) {
    status = "both_empty";
    note = "Empty in both CSV and DB";
  } else if (expectedNorm && !dbNorm) {
    status = "missing_in_db";
    note = "Present in CSV but missing in DB";
  } else if (expectedNorm === dbNorm) {
    status = "exact_match";
    note = "100% verbatim match with CSV";
  } else {
    status = "mismatch";
    note = "Stored text differs from CSV expected string";
  }

  return {
    questionCode,
    questionText: dbAns?.questionTextSnapshot?.en || "",
    csv: {
      narrative: csvNarrative || "",
      classification: csvClassification || "",
      notes: csvNotes || "",
      expectedValue: expectedValue || "",
    },
    db: {
      exists: Boolean(dbAns),
      rawValue: dbRawValue,
      parsedNarrative: parsedDb?.narrative || "",
      parsedClassification: parsedDb?.label || "",
      parsedNotes: parsedDb?.notes || "",
      reviewClassification: dbCoding?.classification || null,
      reviewStarred: Boolean(dbCoding?.starred),
    },
    status,
    note,
  };
}

function findBestResponseMatch({
  candidates,
  usedIds,
  csvName,
  csvFacilityStr,
  datasetKey,
}) {
  const exactName = String(csvName || "").trim().toLowerCase();
  const normName = normalizeKey(csvName);

  const available = candidates.filter((c) => !usedIds.has(String(c._id)));

  // Priority 1: Exact name + Facility match (important when e.g. two Priyankas exist)
  if (csvFacilityStr) {
    const exactFacMatch = available.find((c) => {
      const rName = String(c.respondentName || "").trim().toLowerCase();
      const famName = String(c.family?.householdHeadName || "").trim().toLowerCase();
      const sName = String(c.stakeholder?.fullName || "").trim().toLowerCase().replace(/^dr\.\s*/i, "");
      const nameHit = rName === exactName || famName === exactName || sName === exactName;
      return nameHit && facilityMatches(c._resolvedFacilityName, csvFacilityStr);
    });
    if (exactFacMatch) return exactFacMatch;
  }

  // Priority 2: Exact case-insensitive name match
  const exactMatch = available.find((c) => {
    const rName = String(c.respondentName || "").trim().toLowerCase();
    const famName = String(c.family?.householdHeadName || "").trim().toLowerCase();
    const sName = String(c.stakeholder?.fullName || "").trim().toLowerCase().replace(/^dr\.\s*/i, "");
    return rName === exactName || famName === exactName || sName === exactName;
  });
  if (exactMatch) return exactMatch;

  // Priority 3: Normalized punctuation-stripped name (+ facility preference for facility_staff)
  const normCandidates = available.filter((c) => {
    const rNorm = normalizeKey(c.respondentName);
    const famNorm = normalizeKey(c.family?.householdHeadName);
    const sNorm = normalizeKey(String(c.stakeholder?.fullName || "").replace(/^dr\.\s*/i, ""));
    return (
      (rNorm && rNorm === normName) ||
      (famNorm && famNorm === normName) ||
      (sNorm && sNorm === normName)
    );
  });

  if (normCandidates.length === 1) return normCandidates[0];
  if (normCandidates.length > 1 && datasetKey === "facility" && csvFacilityStr) {
    return (
      normCandidates.find((c) => facilityMatches(c._resolvedFacilityName, csvFacilityStr)) ||
      normCandidates[0]
    );
  }
  return normCandidates[0] || null;
}

/**
 * Compares all 3 production CSV files on disk directly against live MongoDB collections.
 */
export async function getCsvVsDbComparisonReport() {
  await connectToDatabase();

  const dbName = mongoose.connection?.db?.databaseName || "unknown";
  const dbHost = mongoose.connection?.host || "MongoDB Cluster";

  const [
    allResponses,
    facilities,
    villages,
    doctorInterviews,
    totalFamiliesCount,
    totalStakeholdersCount,
  ] = await Promise.all([
    SurveyResponse.find({})
      .populate("family", "familyCode householdHeadName facility village asha")
      .populate("stakeholder", "fullName stakeholderType designation facilityId villageId")
      .populate("surveyRound", "name code")
      .populate("project", "name code")
      .populate("fieldWorker", "name email")
      .sort({ responseCode: 1 })
      .lean(),
    Facility.find({}).select("name code facilityType").lean(),
    Village.find({}).select("name code").lean(),
    DoctorInterview.find({})
      .select("interviewCode doctor facility interviewDate status linkedFamilies")
      .lean(),
    Family.countDocuments({}),
    Stakeholder.countDocuments({}),
  ]);

  const facilityMap = new Map(facilities.map((f) => [String(f._id), f]));
  const villageMap = new Map(villages.map((v) => [String(v._id), v]));
  const docInterviewByDoctorId = new Map(
    doctorInterviews.map((d) => [String(d.doctor), d])
  );

  // Enrich responses with resolved facility & village names
  const enrichedResponses = allResponses.map((r) => {
    const facId =
      r.family?.facility || r.stakeholder?.facilityId || null;
    const vilId =
      r.family?.village || r.stakeholder?.villageId || null;
    const facObj = facId ? facilityMap.get(String(facId)) : null;
    const vilObj = vilId ? villageMap.get(String(vilId)) : null;
    const docInt = r.stakeholder?._id
      ? docInterviewByDoctorId.get(String(r.stakeholder._id)) || null
      : null;

    return {
      ...r,
      _resolvedFacilityName: facObj?.name || "",
      _resolvedFacilityCode: facObj?.code || "",
      _resolvedFacilityType: facObj?.facilityType || "",
      _resolvedVillageName: vilObj?.name || "",
      _resolvedVillageCode: vilObj?.code || "",
      _linkedDoctorInterview: docInt
        ? {
            interviewCode: docInt.interviewCode,
            status: docInt.status,
            linkedFamiliesCount: Array.isArray(docInt.linkedFamilies)
              ? docInt.linkedFamilies.length
              : 0,
          }
        : null,
    };
  });

  const usedResponseIds = new Set();
  const datasets = [];

  for (const dsMeta of CSV_DATASETS) {
    const filePath = path.join(process.cwd(), "public", dsMeta.fileName);
    const fileExists = fs.existsSync(filePath);
    if (!fileExists) {
      datasets.push({
        ...dsMeta,
        fileExists: false,
        error: `CSV file not found at public/${dsMeta.fileName}`,
        summary: {
          csvRows: 0,
          matchedRows: 0,
          exactMatchRows: 0,
          discrepancyRows: 0,
          missingRows: 0,
          totalQuestions: 0,
          matchedQuestions: 0,
        },
        rows: [],
      });
      continue;
    }

    const rawCsv = fs.readFileSync(filePath, "utf-8");
    const parsedGrid = parseCsvContent(rawCsv);
    const headers = parsedGrid[0] || [];
    const dataRows = parsedGrid.slice(1);
    const categoryCandidates = enrichedResponses.filter(
      (r) => r.category === dsMeta.category
    );

    const comparedRows = dataRows.map((r, idx) => {
      const rowNumber = idx + 1;
      let csvRespondentName = "";
      let csvFacility = "";
      let csvVillage = "";
      let csvDateRaw = "";
      let csvDesignation = "";
      let csvInterviewer = "";
      let csvConsent = "";
      const questionExpectations = [];

      if (dsMeta.key === "villager") {
        csvDateRaw = r[1] || "";
        csvRespondentName = r[2] || "";
        csvFacility = r[3] || "";
        csvVillage = r[4] || "";
        csvDesignation = r[5] || "Patient";
        csvConsent = r[6] || "";
        csvInterviewer = "Dileep Kumar";

        const purpose = r[7] || "";
        const episodeDate = r[8] || "";
        const hosp = r[9] || "";
        const b1Text = [
          purpose,
          episodeDate ? `on ${episodeDate}` : "",
          hosp ? `at ${hosp}` : "",
        ]
          .filter(Boolean)
          .join(" ")
          .trim();

        questionExpectations.push({
          questionCode: "B1",
          csvNarrative: b1Text,
          csvClassification: "",
          csvNotes: "",
          expectedValue: b1Text,
        });

        for (let i = 0; i < 9; i++) {
          const colStart = 10 + i * 3;
          const narrative = r[colStart] || "";
          const classification = r[colStart + 1] || "";
          const notes = r[colStart + 2] || "";
          questionExpectations.push({
            questionCode: `F-C${i + 1}`,
            csvNarrative: narrative,
            csvClassification: classification,
            csvNotes: notes,
            expectedValue: buildExpectedAnswerValue(narrative, classification, notes),
          });
        }
      } else if (dsMeta.key === "chw") {
        csvDateRaw = r[1] || "";
        csvInterviewer = r[2] || "";
        csvFacility = r[3] || "";
        csvRespondentName = r[4] || "";
        csvDesignation = r[5] || "ASHA";
        csvVillage = r[6] || "";

        for (let i = 0; i < 9; i++) {
          const colStart = 7 + i * 3;
          const narrative = r[colStart] || "";
          const classification = r[colStart + 1] || "";
          const notes = r[colStart + 2] || "";
          questionExpectations.push({
            questionCode: `A-C${i + 1}`,
            csvNarrative: narrative,
            csvClassification: classification,
            csvNotes: notes,
            expectedValue: buildExpectedAnswerValue(narrative, classification, notes),
          });
        }
      } else if (dsMeta.key === "facility") {
        csvDateRaw = r[1] || "";
        csvInterviewer = r[2] || "";
        csvFacility = r[3] || "";
        csvDesignation = r[6] || "";
        csvRespondentName = r[5] || "";
        csvVillage = r[4] || "";

        for (let i = 0; i < 9; i++) {
          const colStart = 7 + i * 3;
          const narrative = r[colStart] || "";
          const classification = r[colStart + 1] || "";
          const notes = r[colStart + 2] || "";
          questionExpectations.push({
            questionCode: `G-C${i + 1}`,
            csvNarrative: narrative,
            csvClassification: classification,
            csvNotes: notes,
            expectedValue: buildExpectedAnswerValue(narrative, classification, notes),
          });
        }
      }

      const matchedDoc = findBestResponseMatch({
        candidates: categoryCandidates,
        usedIds: usedResponseIds,
        csvName: csvRespondentName,
        csvFacilityStr: csvFacility,
        datasetKey: dsMeta.key,
      });

      if (matchedDoc) {
        usedResponseIds.add(String(matchedDoc._id));
      }

      const ansByCode = new Map(
        (matchedDoc?.answers || []).map((a) => [String(a.questionCode || "").toUpperCase(), a])
      );
      const codingByCode = new Map(
        (matchedDoc?.answerCodings || []).map((c) => [String(c.questionCode || "").toUpperCase(), c])
      );

      const fieldComparisons = questionExpectations.map((qe) =>
        compareQuestionField({
          ...qe,
          dbAns: ansByCode.get(qe.questionCode.toUpperCase()) || null,
          dbCoding: codingByCode.get(qe.questionCode.toUpperCase()) || null,
        })
      );

      const exactCount = fieldComparisons.filter(
        (f) => f.status === "exact_match" || f.status === "both_empty"
      ).length;
      const mismatchCount = fieldComparisons.filter((f) => f.status === "mismatch").length;
      const missingCount = fieldComparisons.filter((f) => f.status === "missing_in_db").length;

      const csvDateIso = parseCsvDateToIsoDay(csvDateRaw);
      const dbDateIso = matchedDoc ? formatDbDateDay(matchedDoc.submittedAt) : "";
      const dateMatches = Boolean(csvDateIso && dbDateIso && csvDateIso === dbDateIso);

      let rowStatus = "missing_in_db";
      if (matchedDoc) {
        if (mismatchCount === 0 && missingCount === 0) {
          rowStatus = "exact_match";
        } else {
          rowStatus = "partial_mismatch";
        }
      }

      return {
        rowNumber,
        rowStatus,
        csv: {
          respondentName: csvRespondentName,
          facility: csvFacility,
          villageOrType: csvVillage,
          designation: csvDesignation,
          interviewDateRaw: csvDateRaw,
          interviewDateIso: csvDateIso,
          interviewer: csvInterviewer,
          consent: csvConsent,
          extraObservations: dsMeta.key === "villager" ? r[37] || "" : "",
        },
        db: matchedDoc
          ? {
              responseId: String(matchedDoc._id),
              responseCode: matchedDoc.responseCode,
              status: matchedDoc.status,
              category: matchedDoc.category,
              respondentName: matchedDoc.respondentName,
              respondentType: matchedDoc.respondentType,
              familyCode: matchedDoc.family?.familyCode || null,
              familyHeadName: matchedDoc.family?.householdHeadName || null,
              stakeholderName: matchedDoc.stakeholder?.fullName || null,
              stakeholderDesignation: matchedDoc.stakeholder?.designation || null,
              facilityName: matchedDoc._resolvedFacilityName,
              facilityCode: matchedDoc._resolvedFacilityCode,
              villageName: matchedDoc._resolvedVillageName,
              submittedDateIso: dbDateIso,
              dateMatches,
              fieldWorkerName: matchedDoc.fieldWorker?.name || "",
              surveyRoundName: matchedDoc.surveyRound?.name || "",
              answersCount: Array.isArray(matchedDoc.answers) ? matchedDoc.answers.length : 0,
              linkedDoctorInterview: matchedDoc._linkedDoctorInterview,
            }
          : null,
        metrics: {
          totalQuestions: fieldComparisons.length,
          exactCount,
          mismatchCount,
          missingCount,
        },
        questions: fieldComparisons,
      };
    });

    const summary = {
      csvRows: comparedRows.length,
      csvColumnCount: headers.length,
      matchedRows: comparedRows.filter((r) => Boolean(r.db)).length,
      exactMatchRows: comparedRows.filter((r) => r.rowStatus === "exact_match").length,
      discrepancyRows: comparedRows.filter((r) => r.rowStatus === "partial_mismatch").length,
      missingRows: comparedRows.filter((r) => r.rowStatus === "missing_in_db").length,
      totalQuestions: comparedRows.reduce((s, r) => s + r.metrics.totalQuestions, 0),
      matchedQuestions: comparedRows.reduce((s, r) => s + r.metrics.exactCount, 0),
    };

    datasets.push({
      ...dsMeta,
      fileExists: true,
      summary,
      rows: comparedRows,
    });
  }

  // Track any extra DB responses (e.g., seeded/test responses prior to CSV import)
  const additionalDbResponses = enrichedResponses
    .filter((r) => !usedResponseIds.has(String(r._id)))
    .map((r) => ({
      responseId: String(r._id),
      responseCode: r.responseCode,
      category: r.category,
      status: r.status,
      respondentName: r.respondentName || r.family?.householdHeadName || r.stakeholder?.fullName || "",
      familyCode: r.family?.familyCode || null,
      facilityName: r._resolvedFacilityName,
      villageName: r._resolvedVillageName,
      submittedDateIso: formatDbDateDay(r.submittedAt),
      answersCount: Array.isArray(r.answers) ? r.answers.length : 0,
      fieldWorkerName: r.fieldWorker?.name || "",
    }));

  const overallTotals = {
    csvTotalRows: datasets.reduce((s, d) => s + d.summary.csvRows, 0),
    matchedRows: datasets.reduce((s, d) => s + d.summary.matchedRows, 0),
    exactMatchRows: datasets.reduce((s, d) => s + d.summary.exactMatchRows, 0),
    discrepancyRows: datasets.reduce((s, d) => s + d.summary.discrepancyRows, 0),
    missingRows: datasets.reduce((s, d) => s + d.summary.missingRows, 0),
    totalQuestions: datasets.reduce((s, d) => s + d.summary.totalQuestions, 0),
    matchedQuestions: datasets.reduce((s, d) => s + d.summary.matchedQuestions, 0),
    dbCollections: {
      totalSurveyResponses: allResponses.length,
      additionalNonCsvResponses: additionalDbResponses.length,
      totalFamilies: totalFamiliesCount,
      totalStakeholders: totalStakeholdersCount,
      totalDoctorInterviews: doctorInterviews.length,
    },
  };

  return {
    success: true,
    connection: {
      dbName,
      dbHost,
      environment: process.env.NODE_ENV || "development",
      checkedAt: new Date().toISOString(),
    },
    overallTotals,
    datasets,
    additionalDbResponses,
  };
}
