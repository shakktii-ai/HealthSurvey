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
 * Formats a single Question + SurveyResponse answer + coding entry for the Interview Review UI.
 */
function formatQuestionItem(q, ans, coding, code, response, revealSensitive, respondentLabel) {
  const rawVal = ans?.value ?? null;
  const parsed = parseAnswerClassification(rawVal);

  let answerText = "";
  if (Array.isArray(rawVal)) {
    answerText = rawVal.join(", ");
  } else if (typeof rawVal === "boolean") {
    answerText = rawVal ? "Yes" : "No";
  } else if (rawVal && typeof rawVal === "object" && rawVal.url) {
    answerText = rawVal.url;
  } else {
    answerText =
      parsed.narrative ||
      (rawVal && typeof rawVal === "string" && parsed.classification === "unclassified"
        ? rawVal
        : parsed.label !== "Missing"
        ? String(rawVal || "")
        : "");
  }

  const indMeta = q ? parseQuestionIndicator(q) : { code, label: "" };
  const indicatorDisplay =
    q?.indicator || (indMeta.label ? `${indMeta.code} · ${indMeta.label}` : code);
  const questionTextEn = q?.text?.en || ans?.questionTextSnapshot?.en || code;
  const questionTextTe = q?.text?.te || ans?.questionTextSnapshot?.te || "";
  const answerType = q?.answerType || ans?.answerType || "long_text";
  const options = Array.isArray(q?.options)
    ? q.options.map((o) => ({
        code: o.code,
        textEn: o.textEn,
        textTe: o.textTe || "",
        value: o.value,
      }))
    : [];

  return {
    questionCode: code,
    indicator: indicatorDisplay,
    indicatorCode: indMeta.code,
    questionTextEn,
    questionTextTe,
    answerType,
    options,
    isRequired: Boolean(q?.isRequired),
    respondentLabel:
      response.category === "family" && !revealSensitive
        ? response.respondentType || "Family"
        : respondentLabel,
    rawValue: rawVal,
    answerText: typeof answerText === "string" ? answerText : String(answerText || ""),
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
}

function isCodableQuestion(q) {
  const code = String(q.code || "").toUpperCase();
  const ind = String(q.indicator || "").trim();
  if (q.isCoded) return true;
  if (/^[A-Z]+-C\d+$/i.test(code) || /^GO-\d+$/i.test(code) || /^C\d+$/i.test(code)) return true;
  if (ind && !["benefit", "baseline profile"].includes(ind.toLowerCase())) return true;
  return false;
}

/**
 * Resolves both codable indicator questions and any remaining background/profile questions
 * for a response from Question Bank + recorded answers.
 */
function buildQuestionsForResponse(response, categoryQuestions = [], revealSensitive = false) {
  const excludedSet = new Set(
    (response.excludedQuestionCodes || []).map((c) => String(c || "").trim().toUpperCase())
  );

  const qByCode = new Map();
  for (const q of categoryQuestions) {
    if (q.status === "archived") continue;
    const code = String(q.code || "").toUpperCase();
    if (excludedSet.has(code)) continue;
    qByCode.set(code, q);
  }

  const ansByCode = new Map();
  for (const a of response.answers || []) {
    const code = String(a.questionCode || "").toUpperCase();
    if (excludedSet.has(code)) continue;
    ansByCode.set(code, a);
  }

  const codingByCode = new Map();
  for (const c of response.answerCodings || []) {
    codingByCode.set(String(c.questionCode || "").toUpperCase(), c);
  }

  const codableFromBank = categoryQuestions
    .filter((q) => {
      if (q.status === "archived") return false;
      const code = String(q.code || "").toUpperCase();
      return !excludedSet.has(code) && isCodableQuestion(q);
    })
    .sort((a, b) =>
      String(a.code).localeCompare(String(b.code), undefined, { numeric: true, sensitivity: "base" })
    );

  const orderedCodableCodes = [];
  const seenCodable = new Set();

  for (const q of codableFromBank) {
    const code = String(q.code || "").toUpperCase();
    if (!seenCodable.has(code)) {
      seenCodable.add(code);
      orderedCodableCodes.push(code);
    }
  }

  // Include any recorded answer codes that represent indicator questions not in bank
  for (const [code] of ansByCode.entries()) {
    if (seenCodable.has(code)) continue;
    if (/^(?:F|A|G|L|D|GO)[-_]?C?\d+$/i.test(code) || codableFromBank.length === 0) {
      seenCodable.add(code);
      orderedCodableCodes.push(code);
    }
  }

  // Collect all remaining Question Bank & recorded questions (background/profile like B1, FP-*)
  const otherFromBank = categoryQuestions
    .filter((q) => {
      if (q.status === "archived") return false;
      const code = String(q.code || "").toUpperCase();
      return !excludedSet.has(code) && !seenCodable.has(code);
    })
    .sort((a, b) => {
      const orderDiff = (a.order ?? 9999) - (b.order ?? 9999);
      if (orderDiff !== 0) return orderDiff;
      return String(a.code).localeCompare(String(b.code), undefined, {
        numeric: true,
        sensitivity: "base",
      });
    });

  const orderedOtherCodes = [];
  const seenOther = new Set();
  for (const q of otherFromBank) {
    const code = String(q.code || "").toUpperCase();
    if (!seenOther.has(code)) {
      seenOther.add(code);
      orderedOtherCodes.push(code);
    }
  }
  for (const [code] of ansByCode.entries()) {
    if (!seenCodable.has(code) && !seenOther.has(code)) {
      seenOther.add(code);
      orderedOtherCodes.push(code);
    }
  }

  const respondentLabel =
    response.stakeholder?.designation ||
    response.respondentType ||
    CATEGORY_LABELS[response.category] ||
    "Respondent";

  const codableItems = orderedCodableCodes.map((code) =>
    formatQuestionItem(
      qByCode.get(code),
      ansByCode.get(code),
      codingByCode.get(code),
      code,
      response,
      revealSensitive,
      respondentLabel
    )
  );

  const otherItems = orderedOtherCodes.map((code) =>
    formatQuestionItem(
      qByCode.get(code),
      ansByCode.get(code),
      codingByCode.get(code),
      code,
      response,
      revealSensitive,
      respondentLabel
    )
  );

  return { codableItems, otherItems };
}

function buildCodableQuestionsForResponse(response, categoryQuestions = [], revealSensitive = false) {
  return buildQuestionsForResponse(response, categoryQuestions, revealSensitive).codableItems;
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

  const [rounds, responses, allQuestions, facilityDocs] = await Promise.all([
    SurveyRound.find({ project: projObjId })
      .select("name code status")
      .sort({ createdAt: 1 })
      .lean(),
    SurveyResponse.find(query)
      .select(
        "responseCode project surveyRound fieldWorker family stakeholder respondentType category submittedAt createdAt excludedQuestionCodes answers.questionCode answerCodings.questionCode answerCodings.classification answerCodings.starred answerCodings.codedByName answerCodings.codedAt"
      )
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
      .select("category code indicator isCoded rounds status")
      .lean(),
    mongoose.models.Facility
      ? mongoose.models.Facility.find({ projectId: projObjId })
          .select("name code facilityType")
          .lean()
      : Promise.resolve([]),
  ]);

  const facilityById = new Map(
    facilityDocs.map((f) => [
      f._id.toString(),
      { id: f._id.toString(), name: f.name, code: f.code, facilityType: f.facilityType },
    ])
  );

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
    .select("category code indicator isCoded text answerType options isRequired order rounds status")
    .lean();

  const { codableItems: items, otherItems: backgroundQuestions } = buildQuestionsForResponse(
    resp,
    questions,
    revealSensitive
  );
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
      status: resp.status,
      revision: resp.revision || 1,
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
      backgroundQuestions,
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

/**
 * Updates (or inserts) the recorded answer for a single question directly from the
 * Interview Review page, archiving the prior snapshot in revisionHistory and writing an audit log.
 */
export async function updateResponseQuestionAnswer(
  responseId,
  { questionCode, answerText, answerNotes = "", answerValue, reason = "" },
  actor
) {
  await connectToDatabase();

  if (!actor || actor.role !== "superadmin") {
    const err = new Error("Access denied. Only Superadmin can edit interview answers.");
    err.statusCode = 403;
    throw err;
  }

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

  const doc = await SurveyResponse.findById(responseId);
  if (!doc) {
    const err = new Error("Survey response not found");
    err.statusCode = 404;
    throw err;
  }

  const qDoc = await Question.findOne({
    project: doc.project,
    category: doc.category,
    code: normCode,
  })
    .select("code answerType text currentVersion options")
    .lean();

  if (!Array.isArray(doc.answers)) {
    doc.answers = [];
  }

  const existingIdx = doc.answers.findIndex(
    (a) => String(a.questionCode || "").toUpperCase() === normCode
  );
  const existingAns = existingIdx >= 0 ? doc.answers[existingIdx] : null;

  if (!qDoc && !existingAns) {
    const err = new Error(`Question ${normCode} was not found for this interview category.`);
    err.statusCode = 404;
    throw err;
  }

  // Compute new value cleanly
  let nextValue;
  if (answerValue !== undefined) {
    nextValue = answerValue;
  } else {
    const cleanText = String(answerText ?? "").trim();
    const cleanNotes = String(answerNotes ?? "").trim();
    nextValue = cleanNotes ? `${cleanText} (Notes: ${cleanNotes})`.trim() : cleanText;
  }

  const now = new Date();
  const actorId = actor.id || actor._id;
  const previousRevision = doc.revision || 1;
  const previousStatus = doc.status;
  const previousAnswersSnapshot = doc.answers.map((a) =>
    typeof a.toObject === "function" ? a.toObject() : { ...a }
  );
  const beforeValue = existingAns ? existingAns.value : null;

  // Preserve historical revision if response was already submitted or amended
  if (doc.status !== "draft") {
    if (!Array.isArray(doc.revisionHistory)) {
      doc.revisionHistory = [];
    }
    doc.revisionHistory.push({
      revision: previousRevision,
      submittedAt: doc.submittedAt || doc.updatedAt || now,
      answers: previousAnswersSnapshot,
      amendedBy: actorId,
      reason: String(reason || "").trim() || `Edited ${normCode} answer in Interview Review`,
    });
    doc.revision = previousRevision + 1;
    doc.status = "amended";
  }

  if (existingIdx >= 0) {
    doc.answers[existingIdx].value = nextValue;
    if (!doc.answers[existingIdx].questionTextSnapshot?.en && qDoc?.text?.en) {
      doc.answers[existingIdx].questionTextSnapshot = {
        en: qDoc.text.en,
        te: qDoc.text.te || "",
      };
    }
  } else {
    doc.answers.push({
      questionId: qDoc._id,
      questionVersionId: null,
      versionNumber: qDoc.currentVersion || 1,
      questionCode: normCode,
      answerType: qDoc.answerType || "long_text",
      value: nextValue,
      questionTextSnapshot: {
        en: qDoc.text?.en || normCode,
        te: qDoc.text?.te || "",
      },
    });
  }

  doc.lastSavedAt = now;
  await doc.save();

  await logAudit({
    actor,
    entityType: "SurveyResponse",
    entityId: doc._id,
    action: "UPDATE",
    before: {
      responseCode: doc.responseCode,
      questionCode: normCode,
      revision: previousRevision,
      status: previousStatus,
      value: beforeValue,
    },
    after: {
      responseCode: doc.responseCode,
      questionCode: normCode,
      revision: doc.revision,
      status: doc.status,
      value: nextValue,
    },
  });

  const parsedUpdated = parseAnswerClassification(nextValue);
  let nextDisplayText = "";
  if (Array.isArray(nextValue)) {
    nextDisplayText = nextValue.join(", ");
  } else if (typeof nextValue === "boolean") {
    nextDisplayText = nextValue ? "Yes" : "No";
  } else if (nextValue && typeof nextValue === "object" && nextValue.url) {
    nextDisplayText = nextValue.url;
  } else {
    nextDisplayText =
      parsedUpdated.narrative ||
      (typeof nextValue === "string" && parsedUpdated.classification === "unclassified"
        ? nextValue
        : parsedUpdated.label !== "Missing"
        ? String(nextValue || "")
        : "");
  }

  return {
    success: true,
    responseStatus: doc.status,
    revision: doc.revision,
    updatedAnswer: {
      questionCode: normCode,
      rawValue: nextValue,
      answerText: nextDisplayText,
      answerNotes: parsedUpdated.notes || "",
    },
  };
}

function isEmptyAnswerValue(val) {
  if (val === null || val === undefined) return true;
  if (typeof val === "boolean") return false;
  if (Array.isArray(val)) return val.length === 0;
  if (typeof val === "object") {
    return !val.url && !val.text && !val.value && !val.narrative;
  }
  return String(val).trim() === "";
}

/**
 * Removes one or all empty questions (questions without a recorded answer)
 * from a SurveyResponse's Interview Review view without affecting Question Bank templates.
 */
export async function deleteEmptyQuestionFromResponse(
  responseId,
  { questionCode = "", deleteAllEmpty = false } = {},
  actor
) {
  await connectToDatabase();

  if (!actor || actor.role !== "superadmin") {
    const err = new Error("Access denied. Only Superadmin can remove questions from review.");
    err.statusCode = 403;
    throw err;
  }

  if (!responseId || !mongoose.Types.ObjectId.isValid(responseId)) {
    const err = new Error("Invalid response ID");
    err.statusCode = 400;
    throw err;
  }

  const doc = await SurveyResponse.findById(responseId);
  if (!doc) {
    const err = new Error("Survey response not found");
    err.statusCode = 404;
    throw err;
  }

  const roundId = getIdString(doc.surveyRound);
  const categoryQuestions = await Question.find({
    project: getIdString(doc.project),
    category: doc.category,
    status: { $ne: "archived" },
    $or: [{ rounds: roundId }, { rounds: { $size: 0 } }, { rounds: { $exists: false } }],
  })
    .select("category code indicator isCoded text answerType options isRequired order rounds status")
    .lean();

  const currentView = buildQuestionsForResponse(doc.toObject(), categoryQuestions, false);
  const allVisible = [...currentView.codableItems, ...currentView.otherItems];
  const emptyCodesInView = allVisible
    .filter((q) => !q.answerText && !q.answerNotes && isEmptyAnswerValue(q.rawValue))
    .map((q) => q.questionCode);

  let targetCodes = [];
  if (deleteAllEmpty) {
    targetCodes = emptyCodesInView;
  } else {
    const normCode = String(questionCode || "").trim().toUpperCase();
    if (!normCode) {
      const err = new Error("questionCode is required");
      err.statusCode = 400;
      throw err;
    }
    const matching = allVisible.find((q) => q.questionCode === normCode);
    if (!matching) {
      const err = new Error(`Question ${normCode} is not present in this survey.`);
      err.statusCode = 404;
      throw err;
    }
    if (matching.answerText || matching.answerNotes || !isEmptyAnswerValue(matching.rawValue)) {
      const err = new Error(
        `Question ${normCode} already has a recorded answer. Only empty questions can be deleted.`
      );
      err.statusCode = 400;
      throw err;
    }
    targetCodes = [normCode];
  }

  if (targetCodes.length === 0) {
    const codedCount = currentView.codableItems.filter((i) => Boolean(i.classification)).length;
    return {
      success: true,
      deletedCodes: [],
      questions: currentView.codableItems,
      backgroundQuestions: currentView.otherItems,
      progress: {
        codedCount,
        totalCount: currentView.codableItems.length,
        isComplete:
          currentView.codableItems.length > 0 &&
          codedCount >= currentView.codableItems.length,
      },
    };
  }

  const targetSet = new Set(targetCodes);
  const existingExcluded = new Set(
    (doc.excludedQuestionCodes || []).map((c) => String(c || "").toUpperCase())
  );
  for (const c of targetCodes) existingExcluded.add(c);
  doc.excludedQuestionCodes = Array.from(existingExcluded);

  if (Array.isArray(doc.answers)) {
    doc.answers = doc.answers.filter(
      (a) => !targetSet.has(String(a.questionCode || "").toUpperCase())
    );
  }
  if (Array.isArray(doc.answerCodings)) {
    doc.answerCodings = doc.answerCodings.filter(
      (c) => !targetSet.has(String(c.questionCode || "").toUpperCase())
    );
  }

  doc.lastSavedAt = new Date();
  await doc.save();

  await logAudit({
    actor,
    entityType: "SurveyResponse",
    entityId: doc._id,
    action: "UPDATE",
    after: {
      responseCode: doc.responseCode,
      action: deleteAllEmpty ? "DELETE_ALL_EMPTY_QUESTIONS" : "DELETE_EMPTY_QUESTION",
      deletedQuestionCodes: targetCodes,
    },
  });

  const updatedView = buildQuestionsForResponse(doc.toObject(), categoryQuestions, false);
  const codedCount = updatedView.codableItems.filter((i) => Boolean(i.classification)).length;

  return {
    success: true,
    deletedCodes: targetCodes,
    questions: updatedView.codableItems,
    backgroundQuestions: updatedView.otherItems,
    progress: {
      codedCount,
      totalCount: updatedView.codableItems.length,
      isComplete:
        updatedView.codableItems.length > 0 &&
        codedCount >= updatedView.codableItems.length,
    },
  };
}
