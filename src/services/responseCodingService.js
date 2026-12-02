import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import SurveyResponse from "@/models/SurveyResponse";
import DoctorInterview from "@/models/DoctorInterview";
import Question from "@/models/Question";
import Project from "@/models/Project";
import SurveyRound from "@/models/SurveyRound";
import Family from "@/models/Family";
import Stakeholder from "@/models/Stakeholder";
import { CODING_CLASSIFICATION_VALUES } from "@/models/schemas/answerCodingSchema";
import { logAudit } from "@/lib/audit";
import { parseAnswerClassification, parseQuestionIndicator } from "@/utils/triangulation";

const CATEGORY_INTERVIEW_TITLES = {
  family: "Family interview",
  asha: "ASHA interview",
  facility_staff: "Facility interview",
  doctor: "Doctor interview",
  light_touch: "Light-touch phone interview",
  govt_official: "Government official interview",
};

const CATEGORY_LABELS = {
  family: "Family",
  asha: "ASHA",
  facility_staff: "Facility staff",
  doctor: "Doctor",
  light_touch: "Light-touch",
  govt_official: "Govt official",
};

function getIdString(val) {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (val._id) return val._id.toString();
  return val.toString();
}

function maskName(name) {
  if (!name) return "";
  return `${String(name).charAt(0)}*** (Masked)`;
}

/**
 * Generates contextual coding guide hints for an indicator/question.
 */
function buildCodingGuideHints(indicatorStr = "", questionText = "") {
  const ind = indicatorStr.toLowerCase();
  if (ind.includes("cost") || ind.includes("financial") || ind.includes("c1")) {
    return {
      clear_change: "Clear reduction in out-of-pocket costs, borrowing, or travel expenses compared to before.",
      mixed: "Some expenses reduced (e.g., test free), while travel, medicine, or indirect costs still persist.",
      no_change: "Costs, borrowing, or financial barriers remain unchanged from baseline.",
      not_applicable: "Respondent had no relevant expense or could not assess financial change.",
    };
  }
  if (ind.includes("time") || ind.includes("travel") || ind.includes("c2")) {
    return {
      clear_change: "Noticeably shorter wait times, faster report/sample turnaround, or reduced travel distance.",
      mixed: "Travel or turnaround improved in some cases, or still required long wait/follow-up trips.",
      no_change: "Travel time, distance, or turnaround time remained the same as before.",
      not_applicable: "No travel/turnaround episode occurred or unable to assess.",
    };
  }
  if (ind.includes("diagnostic") || ind.includes("test") || ind.includes("c3")) {
    return {
      clear_change: "Required diagnostic tests were completed reliably and timely via the PHC/drone service.",
      mixed: "Some tests were accessible, while others required referral or experienced delays.",
      no_change: "Patient/provider still unable to get needed diagnostic tests locally.",
      not_applicable: "No diagnostic test was needed during this episode.",
    };
  }
  if (ind.includes("stock") || ind.includes("medicine") || ind.includes("c4")) {
    return {
      clear_change: "Required medicines/supplies were consistently in stock when needed.",
      mixed: "Partial availability; occasional stockouts or alternate sourcing required.",
      no_change: "Frequent stockouts or medicines still unavailable when needed.",
      not_applicable: "No medicines were required or stock status not observed.",
    };
  }
  if (ind.includes("adoption") || ind.includes("c5")) {
    return {
      clear_change: "Staff/providers treat drone delivery as a routine, established part of service delivery.",
      mixed: "Used occasionally or by some staff, but not yet consistent across all cases.",
      no_change: "Service is unused, in early trials, or treated as an external/unusual process.",
      not_applicable: "Respondent had no direct experience with PHC provider adoption.",
    };
  }
  if (ind.includes("workflow") || ind.includes("c6")) {
    return {
      clear_change: "Noticeably smoother handling, faster intake/reporting, and integrated PHC workflow.",
      mixed: "Some workflow steps improved while manual handoffs or delays remain.",
      no_change: "PHC handling and workflow feel identical to prior visits.",
      not_applicable: "Respondent could not observe or assess PHC workflow changes.",
    };
  }
  return {
    clear_change: `Strong, specific evidence of positive change for ${questionText ? "this indicator" : "the question"}.`,
    mixed: "Partial or inconsistent change across cases, locations, or time.",
    no_change: "No observable improvement or situation remains the same as before.",
    not_applicable: "No experience during the period or insufficient information to code.",
  };
}

/**
 * Resolves the ordered list of codable questions for a response from Question Bank + recorded answers.
 */
function buildCodableQuestionsForResponse(response, categoryQuestions = [], revealSensitive = false) {
  const qByCode = new Map();
  for (const q of categoryQuestions) {
    if (q.status === "archived") continue;
    qByCode.set(String(q.code || "").toUpperCase(), q);
  }

  const ansByCode = new Map();
  for (const a of response.answers || []) {
    ansByCode.set(String(a.questionCode || "").toUpperCase(), a);
  }

  const codingByCode = new Map();
  for (const c of response.answerCodings || []) {
    codingByCode.set(String(c.questionCode || "").toUpperCase(), c);
  }

  // Determine ordered codable question codes:
  // Prefer Question Bank questions that have an indicator (excluding non-coded background/profile like B1/B2/FP-*)
  const codableFromBank = categoryQuestions
    .filter((q) => {
      if (q.status === "archived") return false;
      const code = String(q.code || "").toUpperCase();
      const ind = String(q.indicator || "").trim();
      if (q.isCoded) return true;
      if (/^[A-Z]+-C\d+$/i.test(code) || /^GO-\d+$/i.test(code) || /^C\d+$/i.test(code)) return true;
      if (ind && !["benefit", "baseline profile"].includes(ind.toLowerCase())) return true;
      return false;
    })
    .sort((a, b) =>
      String(a.code).localeCompare(String(b.code), undefined, { numeric: true, sensitivity: "base" })
    );

  const orderedCodes = [];
  const seen = new Set();

  for (const q of codableFromBank) {
    const code = String(q.code || "").toUpperCase();
    if (!seen.has(code)) {
      seen.add(code);
      orderedCodes.push(code);
    }
  }

  // Include any recorded answer codes that represent indicator questions not in bank
  for (const [code] of ansByCode.entries()) {
    if (seen.has(code)) continue;
    if (/^(?:F|A|G|L|D|GO)[-_]?C?\d+$/i.test(code) || codableFromBank.length === 0) {
      seen.add(code);
      orderedCodes.push(code);
    }
  }

  const respondentLabel =
    response.stakeholder?.designation ||
    response.respondentType ||
    CATEGORY_LABELS[response.category] ||
    "Respondent";

  const items = orderedCodes.map((code) => {
    const q = qByCode.get(code);
    const ans = ansByCode.get(code);
    const coding = codingByCode.get(code);

    const rawVal = ans?.value ?? null;
    const parsed = parseAnswerClassification(rawVal);
    const verbatimText =
      parsed.narrative ||
      (rawVal && typeof rawVal === "string" && parsed.classification === "unclassified"
        ? rawVal
        : parsed.label !== "Missing"
        ? rawVal
        : "");

    const indMeta = q
      ? parseQuestionIndicator(q)
      : { code, label: "" };
    const indicatorDisplay = q?.indicator || (indMeta.label ? `${indMeta.code} · ${indMeta.label}` : code);
    const questionTextEn =
      q?.text?.en || ans?.questionTextSnapshot?.en || code;
    const questionTextTe =
      q?.text?.te || ans?.questionTextSnapshot?.te || "";

    return {
      questionCode: code,
      indicator: indicatorDisplay,
      indicatorCode: indMeta.code,
      questionTextEn,
      questionTextTe,
      respondentLabel:
        response.category === "family" && !revealSensitive
          ? response.respondentType || "Family"
          : respondentLabel,
      answerText: typeof verbatimText === "string" ? verbatimText : String(verbatimText || ""),
      answerNotes: parsed.notes || "",
      importedClassificationHint:
        parsed.classification !== "unclassified" && parsed.classification !== "missing"
          ? parsed.classification
          : null,
      classification: coding?.classification || null,
      starred: Boolean(coding?.starred),
      notes: coding?.notes || "",
      codedByName: coding?.codedByName || "",
      codedAt: coding?.codedAt || null,
      guideHints: buildCodingGuideHints(indicatorDisplay, questionTextEn),
    };
  });

  return items;
}

/**
 * Lists submitted SurveyResponses formatted as Coding Review cards.
 */
export async function listCodingReviews({
  projectId = "",
  surveyRoundId = "",
  facilityId = "",
  category = "",
  codingStatus = "all", // "all" | "not_started" | "in_progress" | "complete"
  search = "",
  page = 1,
  limit = 20,
} = {}) {
  await connectToDatabase();

  const activeProjects = await Project.find({ status: { $ne: "archived" } })
    .select("name code status")
    .sort({ createdAt: 1 })
    .lean();

  let selectedProject = null;
  if (projectId && mongoose.Types.ObjectId.isValid(projectId)) {
    selectedProject = activeProjects.find((p) => p._id.toString() === projectId) || null;
  }
  if (!selectedProject && activeProjects.length > 0) {
    selectedProject = activeProjects[0];
  }

  if (!selectedProject) {
    return {
      success: true,
      context: { project: null, projects: [], rounds: [], facilities: [] },
      summary: { total: 0, complete: 0, inProgress: 0, notStarted: 0 },
      items: [],
      pagination: { total: 0, page: 1, limit, totalPages: 1 },
    };
  }

  const projObjId = selectedProject._id;

  const query = {
    project: projObjId,
    status: { $in: ["submitted", "amended"] },
  };
  if (surveyRoundId && mongoose.Types.ObjectId.isValid(surveyRoundId)) {
    query.surveyRound = new mongoose.Types.ObjectId(surveyRoundId);
  }
  if (category) {
    query.category = category;
  }

  const [rounds, responses, allQuestions, allFamilies] = await Promise.all([
    SurveyRound.find({ project: projObjId })
      .select("name code status")
      .sort({ createdAt: 1 })
      .lean(),
    SurveyResponse.find(query)
      .populate("surveyRound", "name code")
      .populate("fieldWorker", "name email")
      .populate({
        path: "family",
        select: "familyCode householdHeadName facility village asha",
        populate: [
          { path: "facility", select: "name code facilityType" },
          { path: "village", select: "name code" },
        ],
      })
      .populate({
        path: "stakeholder",
        select: "fullName designation stakeholderType facilityId villageId",
      })
      .sort({ submittedAt: -1, createdAt: -1 })
      .lean(),
    Question.find({
      project: projObjId,
      status: { $ne: "archived" },
    })
      .select("category code indicator isCoded text rounds status")
      .lean(),
    Family.find({ project: projObjId })
      .populate("facility", "name code facilityType")
      .select("facility")
      .lean(),
  ]);

  // Load facility lookup for stakeholders whose facilityId isn't populated directly
  const Facility = mongoose.models.Facility;
  const facilityDocs = Facility
    ? await Facility.find({ projectId: projObjId }).select("name code facilityType").lean()
    : [];
  const facilityById = new Map(
    facilityDocs.map((f) => [
      f._id.toString(),
      { id: f._id.toString(), name: f.name, code: f.code, facilityType: f.facilityType },
    ])
  );
  for (const fam of allFamilies) {
    if (fam.facility?._id) {
      facilityById.set(fam.facility._id.toString(), {
        id: fam.facility._id.toString(),
        name: fam.facility.name,
        code: fam.facility.code,
        facilityType: fam.facility.facilityType,
      });
    }
  }

  const questionsByCategory = new Map();
  for (const q of allQuestions) {
    if (!questionsByCategory.has(q.category)) questionsByCategory.set(q.category, []);
    questionsByCategory.get(q.category).push(q);
  }

  const searchTerm = search.trim().toLowerCase();
  const summary = { total: 0, complete: 0, inProgress: 0, notStarted: 0 };
  const cards = [];

  for (const resp of responses) {
    const facId =
      getIdString(resp.family?.facility) || getIdString(resp.stakeholder?.facilityId);
    if (facilityId && mongoose.Types.ObjectId.isValid(facilityId) && facId !== facilityId) {
      continue;
    }

    const facilityObj = facId ? facilityById.get(facId) || resp.family?.facility || null : null;
    const catQuestions = (questionsByCategory.get(resp.category) || []).filter((q) => {
      if (!q.rounds || q.rounds.length === 0) return true;
      const rId = getIdString(resp.surveyRound);
      return q.rounds.some((r) => getIdString(r) === rId);
    });

    const codableItems = buildCodableQuestionsForResponse(resp, catQuestions, false);
    const totalCodable = codableItems.length;
    const codedItems = codableItems.filter((item) => Boolean(item.classification));
    const codedCount = codedItems.length;
    const starredCount = codableItems.filter((item) => item.starred).length;

    let cardCodingStatus = "not_started";
    if (totalCodable > 0 && codedCount >= totalCodable) cardCodingStatus = "complete";
    else if (codedCount > 0) cardCodingStatus = "in_progress";

    // Card display title matching screenshot pattern
    let cardTitle = resp.responseCode;
    if (resp.category === "family" && resp.family?.familyCode) {
      cardTitle = resp.family.familyCode;
    } else if (resp.stakeholder?.designation) {
      cardTitle = resp.stakeholder.designation;
    } else if (resp.respondentType) {
      cardTitle = resp.respondentType;
    } else if (resp.stakeholder?.fullName) {
      cardTitle = resp.stakeholder.fullName;
    }

    const stakeholderName = resp.stakeholder?.fullName || "";
    const enumeratorName = resp.fieldWorker?.name || "Unassigned";

    // Find latest coder name
    const latestCoded = codedItems
      .slice()
      .sort((a, b) => new Date(b.codedAt || 0) - new Date(a.codedAt || 0))[0];
    const coderName = latestCoded?.codedByName || "";

    if (searchTerm) {
      const hay = [
        resp.responseCode,
        cardTitle,
        stakeholderName,
        resp.family?.familyCode,
        facilityObj?.name,
        enumeratorName,
        coderName,
        resp.category,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(searchTerm)) continue;
    }

    summary.total += 1;
    if (cardCodingStatus === "complete") summary.complete += 1;
    else if (cardCodingStatus === "in_progress") summary.inProgress += 1;
    else summary.notStarted += 1;

    if (codingStatus !== "all" && cardCodingStatus !== codingStatus) {
      continue;
    }

    cards.push({
      id: resp._id.toString(),
      sourceType: "survey_response",
      responseCode: resp.responseCode,
      title: cardTitle,
      subtitleName: stakeholderName || (resp.category === "family" ? "" : resp.respondentType || ""),
      category: resp.category,
      categoryLabel: CATEGORY_LABELS[resp.category] || resp.category,
      roundName: resp.surveyRound?.name || "",
      roundCode: resp.surveyRound?.code || "",
      facilityName: facilityObj?.name || "Unassigned Facility",
      facilityId: facId || "",
      interviewDate: resp.submittedAt || resp.createdAt,
      enumeratorName,
      coderName,
      codedCount,
      totalCodable,
      starredCount,
      codingStatus: cardCodingStatus,
    });
  }

  const safeLimit = Math.max(1, Math.min(60, Number(limit) || 20));
  const safePage = Math.max(1, Number(page) || 1);
  const total = cards.length;
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const clampedPage = Math.min(safePage, totalPages);
  const startIdx = (clampedPage - 1) * safeLimit;
  const pagedItems = cards.slice(startIdx, startIdx + safeLimit);

  return {
    success: true,
    context: {
      project: {
        id: projObjId.toString(),
        name: selectedProject.name,
        code: selectedProject.code,
      },
      projects: activeProjects.map((p) => ({
        id: p._id.toString(),
        name: p.name,
        code: p.code,
      })),
      rounds: rounds.map((r) => ({
        id: r._id.toString(),
        name: r.name,
        code: r.code,
        status: r.status,
      })),
      facilities: Array.from(facilityById.values()).sort((a, b) =>
        a.name.localeCompare(b.name)
      ),
    },
    summary,
    items: pagedItems,
    pagination: {
      total,
      page: clampedPage,
      limit: safeLimit,
      totalPages,
    },
  };
}

/**
 * Fetches full detail for coding a single SurveyResponse.
 */
export async function getCodingReviewDetail(responseId, { revealSensitive = false } = {}, actor = null) {
  await connectToDatabase();

  if (!responseId || !mongoose.Types.ObjectId.isValid(responseId)) {
    const err = new Error("Invalid response ID");
    err.statusCode = 400;
    throw err;
  }

  const resp = await SurveyResponse.findById(responseId)
    .populate("project", "name code")
    .populate("surveyRound", "name code")
    .populate("fieldWorker", "name email")
    .populate({
      path: "family",
      select: "familyCode householdHeadName facility village asha",
      populate: [
        { path: "facility", select: "name code facilityType" },
        { path: "village", select: "name code" },
        { path: "asha", select: "fullName designation" },
      ],
    })
    .populate({
      path: "stakeholder",
      select: "fullName designation stakeholderType facilityId villageId",
    })
    .lean();

  if (!resp) {
    const err = new Error("Survey response not found");
    err.statusCode = 404;
    throw err;
  }

  if (revealSensitive && actor) {
    await logAudit({
      actor,
      entityType: "SurveyResponse",
      entityId: resp._id,
      action: "INSPECT",
      after: {
        action: "REVEAL_PII_CODING",
        responseCode: resp.responseCode,
      },
    });
  }

  const Facility = mongoose.models.Facility;
  const Village = mongoose.models.Village;

  let facilityObj = resp.family?.facility || null;
  if (!facilityObj && resp.stakeholder?.facilityId && Facility) {
    facilityObj = await Facility.findById(resp.stakeholder.facilityId)
      .select("name code facilityType")
      .lean();
  }

  let villageObj = resp.family?.village || null;
  if (!villageObj && resp.stakeholder?.villageId && Village) {
    villageObj = await Village.findById(resp.stakeholder.villageId)
      .select("name code")
      .lean();
  }

  let ashaName = resp.family?.asha?.fullName || "";
  if (!ashaName && resp.category === "asha" && resp.stakeholder?.fullName) {
    ashaName = resp.stakeholder.fullName;
  }

  const roundId = getIdString(resp.surveyRound);
  const questions = await Question.find({
    project: getIdString(resp.project),
    category: resp.category,
    status: { $ne: "archived" },
    $or: [{ rounds: roundId }, { rounds: { $size: 0 } }, { rounds: { $exists: false } }],
  })
    .select("category code indicator isCoded text rounds status")
    .lean();

  const items = buildCodableQuestionsForResponse(resp, questions, revealSensitive);
  const codedCount = items.filter((i) => Boolean(i.classification)).length;

  const designationOrCode =
    resp.category === "family"
      ? resp.family?.familyCode || resp.responseCode
      : resp.stakeholder?.designation || resp.respondentType || resp.responseCode;

  return {
    success: true,
    item: {
      id: resp._id.toString(),
      responseCode: resp.responseCode,
      interviewTitle: CATEGORY_INTERVIEW_TITLES[resp.category] || "Survey interview",
      category: resp.category,
      categoryLabel: CATEGORY_LABELS[resp.category] || resp.category,
      roundName: resp.surveyRound?.name || "",
      roundCode: resp.surveyRound?.code || "",
      designationOrCode,
      respondentDisplayName:
        resp.category === "family"
          ? revealSensitive
            ? resp.family?.householdHeadName || resp.respondentName
            : maskName(resp.family?.householdHeadName || resp.respondentName)
          : resp.stakeholder?.fullName || resp.respondentName || "",
      mode: resp.category === "light_touch" ? "Phone call" : "In person",
      interviewDate: resp.submittedAt || resp.createdAt,
      facilityName: facilityObj?.name || "—",
      villageName: villageObj?.name || "—",
      ashaName: ashaName || "—",
      enumeratorName: resp.fieldWorker?.name || "—",
      familyId: getIdString(resp.family) || null,
      progress: {
        codedCount,
        totalCount: items.length,
        isComplete: items.length > 0 && codedCount >= items.length,
      },
      questions: items,
    },
  };
}

/**
 * Instantly saves a single question coding (3-dot classification click, star toggle, or notes)
 * on a SurveyResponse (or DoctorInterview).
 */
export async function updateQuestionCoding(
  responseId,
  { questionCode, classification, starred, notes, sourceType = "survey_response" },
  actor
) {
  await connectToDatabase();

  if (!responseId || !mongoose.Types.ObjectId.isValid(responseId)) {
    const err = new Error("Invalid response ID");
    err.statusCode = 400;
    throw err;
  }

  const normCode = String(questionCode || "").trim().toUpperCase();
  if (!normCode) {
    const err = new Error("questionCode is required");
    err.statusCode = 400;
    throw err;
  }

  if (
    classification !== undefined &&
    classification !== null &&
    !CODING_CLASSIFICATION_VALUES.includes(classification)
  ) {
    const err = new Error(`Invalid classification value: ${classification}`);
    err.statusCode = 400;
    throw err;
  }

  const Model = sourceType === "doctor_interview" ? DoctorInterview : SurveyResponse;
  const doc = await Model.findById(responseId);
  if (!doc) {
    const err = new Error("Response record not found");
    err.statusCode = 404;
    throw err;
  }

  if (!Array.isArray(doc.answerCodings)) {
    doc.answerCodings = [];
  }

  const now = new Date();
  const actorId = actor.id || actor._id;
  const actorName = actor.name || actor.email || "Reviewer";

  let entry = doc.answerCodings.find(
    (c) => String(c.questionCode || "").toUpperCase() === normCode
  );

  if (!entry) {
    entry = {
      questionCode: normCode,
      classification: null,
      starred: false,
      notes: "",
      codedBy: actorId,
      codedByName: actorName,
      codedAt: now,
    };
    doc.answerCodings.push(entry);
    entry = doc.answerCodings[doc.answerCodings.length - 1];
  }

  if (classification !== undefined) {
    entry.classification = classification;
    entry.codedBy = actorId;
    entry.codedByName = actorName;
    entry.codedAt = classification ? now : null;
  }

  if (typeof starred === "boolean") {
    entry.starred = starred;
  }

  if (typeof notes === "string") {
    entry.notes = notes.trim();
  }

  await doc.save();

  await logAudit({
    actor,
    entityType: sourceType === "doctor_interview" ? "DoctorInterview" : "SurveyResponse",
    entityId: doc._id,
    action: "CODE_RESPONSE",
    after: {
      responseCode: doc.responseCode || doc.interviewCode,
      questionCode: normCode,
      classification: entry.classification,
      starred: entry.starred,
    },
  });

  return {
    success: true,
    coding: {
      questionCode: entry.questionCode,
      classification: entry.classification,
      starred: entry.starred,
      notes: entry.notes,
      codedByName: entry.codedByName,
      codedAt: entry.codedAt,
    },
  };
}
