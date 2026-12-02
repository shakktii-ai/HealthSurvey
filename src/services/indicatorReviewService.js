import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import Project from "@/models/Project";
import SurveyRound from "@/models/SurveyRound";
import Family from "@/models/Family";
import Stakeholder from "@/models/Stakeholder";
import DoctorInterview from "@/models/DoctorInterview";
import Question from "@/models/Question";
import SurveyResponse from "@/models/SurveyResponse";
import IndicatorReview, {
  VERIFICATION_STATUS_VALUES,
  REVIEW_ENTITY_TYPES,
} from "@/models/IndicatorReview";
import { logAudit } from "@/lib/audit";
import {
  CLASSIFICATION_META,
  deriveIndicatorsFromQuestions,
  parseQuestionIndicator,
  parseAnswerClassification,
  aggregateFacilityClassifications,
  computeAutomaticVerificationStatus,
} from "@/utils/triangulation";

function maskName(name) {
  if (!name) return "";
  return `${String(name).charAt(0)}*** (Masked)`;
}

function getIdString(val) {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (val._id) return val._id.toString();
  return val.toString();
}

function pickLatestResponse(existing, candidate) {
  if (!existing) return candidate;
  const exTime = new Date(existing.submittedAt || existing.updatedAt || existing.createdAt || 0).getTime();
  const candTime = new Date(candidate.submittedAt || candidate.updatedAt || candidate.createdAt || 0).getTime();
  return candTime >= exTime ? candidate : existing;
}

function resolveFamilyAsha(family, ashaList, ashaResponseByStakeholderId) {
  const candidateIds = [];
  if (family.asha) candidateIds.push(getIdString(family.asha));
  if (Array.isArray(family.ashas)) {
    for (const a of family.ashas) {
      const id = getIdString(a);
      if (id && !candidateIds.includes(id)) candidateIds.push(id);
    }
  }

  for (const id of candidateIds) {
    const found = ashaList.find((s) => s._id.toString() === id);
    if (found) return found;
  }

  const villageId = getIdString(family.village);
  if (villageId) {
    const villageAshas = ashaList.filter(
      (s) => getIdString(s.villageId || s.village) === villageId
    );
    const withResp = villageAshas.find((s) => ashaResponseByStakeholderId.has(s._id.toString()));
    if (withResp) return withResp;
    if (villageAshas.length > 0) return villageAshas[0];
  }

  const facilityId = getIdString(family.facility);
  if (facilityId) {
    const facAshas = ashaList.filter(
      (s) => getIdString(s.facilityId || s.facility) === facilityId
    );
    const withResp = facAshas.find((s) => ashaResponseByStakeholderId.has(s._id.toString()));
    if (withResp) return withResp;
    if (facAshas.length > 0) return facAshas[0];
  }

  return null;
}

function mapReviewMetadata(reviewDoc, automaticStatus) {
  const isOverridden = Boolean(reviewDoc && reviewDoc.isOverridden);
  const isReviewed = Boolean(
    reviewDoc && (reviewDoc.isReviewed !== false || reviewDoc.isOverridden)
  );
  const finalStatus = isReviewed ? reviewDoc.finalStatus : automaticStatus;

  return {
    automaticStatus,
    finalStatus,
    isReviewed,
    isOverridden,
    reviewedBy: reviewDoc?.reviewedBy
      ? {
          id: getIdString(reviewDoc.reviewedBy),
          name: reviewDoc.reviewedBy.name || "",
          email: reviewDoc.reviewedBy.email || "",
        }
      : null,
    reviewedAt: reviewDoc?.reviewedAt || null,
    overrideReason: reviewDoc?.overrideReason || "",
    reviewerNotes: reviewDoc?.reviewerNotes || "",
    overriddenBy: reviewDoc?.overriddenBy
      ? {
          id: getIdString(reviewDoc.overriddenBy),
          name: reviewDoc.overriddenBy.name || "",
          email: reviewDoc.overriddenBy.email || "",
        }
      : null,
    overriddenAt: reviewDoc?.overriddenAt || null,
    history: Array.isArray(reviewDoc?.history)
      ? reviewDoc.history.map((h) => ({
          action: h.action,
          previousStatus: h.previousStatus,
          newStatus: h.newStatus,
          wasOverridden: h.wasOverridden,
          reason: h.reason || "",
          notes: h.notes || "",
          changedBy: h.changedBy
            ? {
                id: getIdString(h.changedBy),
                name: h.changedBy.name || "",
                email: h.changedBy.email || "",
              }
            : null,
          changedAt: h.changedAt,
        }))
      : [],
  };
}

function buildAnswerMap(resp) {
  const map = new Map();
  if (resp?.answers) {
    for (const a of resp.answers) {
      map.set(String(a.questionCode || "").toUpperCase(), a);
    }
  }
  return map;
}

/**
 * Resolves an indicator answer's classification & narrative strictly from
 * explicit human review ratings saved in `answerCodings` (/admin/survey-responses/coding).
 * Bulk-imported classification prefixes in raw answer text are stripped for display
 * only and do NOT auto-mark an answer as Clear change / Mixed / No change.
 */
function resolveAnswerWithCoding(resp, qCode, answerMap = null) {
  if (!resp || !qCode) {
    return { classification: "missing", label: "Missing", narrative: "", notes: "", rawValue: null };
  }
  const upperCode = String(qCode).toUpperCase();
  const ans = answerMap ? answerMap.get(upperCode) : buildAnswerMap(resp).get(upperCode);
  const parsed = parseAnswerClassification(ans?.value);

  const coding = Array.isArray(resp.answerCodings)
    ? resp.answerCodings.find((c) => String(c.questionCode || "").toUpperCase() === upperCode)
    : null;

  if (coding && coding.classification && CLASSIFICATION_META[coding.classification]) {
    return {
      ...parsed,
      classification: coding.classification,
      label: CLASSIFICATION_META[coding.classification].label,
      notes: coding.notes || parsed.notes,
      codedByName: coding.codedByName || "",
      codedAt: coding.codedAt || null,
      starred: Boolean(coding.starred),
      rawValue: ans?.value ?? null,
    };
  }

  const hasRecordedAnswer =
    Boolean(parsed.narrative) ||
    (ans?.value !== null && ans?.value !== undefined && String(ans.value).trim() !== "");

  if (hasRecordedAnswer) {
    return {
      ...parsed,
      classification: "unclassified",
      label: CLASSIFICATION_META.unclassified.label,
      rawValue: ans?.value ?? null,
    };
  }

  return {
    ...parsed,
    classification: "missing",
    label: CLASSIFICATION_META.missing.label,
    rawValue: null,
  };
}

function buildFamilyIndicatorRows({
  family,
  familyResponse,
  ashaStakeholder,
  ashaResponse,
  facilityStaffResponses,
  doctorLinks = [],
  lightTouchResponse = null,
  reviewByCode,
  indicators,
  revealSensitive,
}) {
  const familyAnswerMap = buildAnswerMap(familyResponse);
  const ashaAnswerMap = buildAnswerMap(ashaResponse);
  const lightTouchMap = buildAnswerMap(lightTouchResponse);

  const staffAnswerMaps = facilityStaffResponses.map((resp) => ({
    resp,
    map: buildAnswerMap(resp),
  }));

  const doctorEvidenceSources = doctorLinks.map((dl) => ({
    ...dl,
    answerMap: buildAnswerMap(dl.response || dl.interview),
  }));

  return indicators.map((ind) => {
    const famParsed = resolveAnswerWithCoding(familyResponse, ind.familyCode, familyAnswerMap);
    const ashaParsed = resolveAnswerWithCoding(ashaResponse, ind.ashaCode, ashaAnswerMap);
    const ltParsed = resolveAnswerWithCoding(lightTouchResponse, ind.lightTouchCode, lightTouchMap);

    const staffEvidence = staffAnswerMaps.map(({ resp, map }) => {
      const parsed = resolveAnswerWithCoding(resp, ind.facilityCode, map);
      return {
        responseId: resp._id.toString(),
        responseCode: resp.responseCode,
        staffId: resp.stakeholder?._id ? resp.stakeholder._id.toString() : getIdString(resp.stakeholder),
        staffName: resp.stakeholder?.fullName || resp.respondentName || "Facility Staff",
        designation: resp.stakeholder?.designation || resp.respondentType || "Staff",
        stakeholderType: resp.stakeholder?.stakeholderType || "facility_staff",
        submittedAt: resp.submittedAt || null,
        classification: parsed.classification,
        label: parsed.label,
        narrative: parsed.narrative,
        notes: parsed.notes,
        rawValue: parsed.rawValue ?? null,
      };
    });

    const doctorDetails = doctorEvidenceSources.map((dl) => {
      const qCode = ind.doctorCode || ind.facilityCode;
      const docSource = dl.response || dl.interview;
      const parsed = resolveAnswerWithCoding(docSource, qCode, dl.answerMap);
      return {
        interviewId: dl.interview?._id?.toString() || null,
        interviewCode: dl.interview?.interviewCode || null,
        doctorName: dl.doctorName,
        designation: dl.designation || "Medical Officer",
        classification: parsed.classification,
        label: parsed.label,
        narrative: parsed.narrative,
        assessment: dl.familyAssessment || null,
        responseId: dl.response?._id?.toString() || null,
        responseCode: dl.response?.responseCode || null,
      };
    });

    const facilityAgg = aggregateFacilityClassifications(staffEvidence);
    const automaticStatus = computeAutomaticVerificationStatus(
      famParsed.classification,
      ashaParsed.classification,
      facilityAgg.classification
    );

    const reviewByInd = reviewByCode.get(ind.code) || null;
    const reviewMeta = mapReviewMetadata(reviewByInd, automaticStatus);

    return {
      indicatorCode: ind.code,
      indicatorLabel: ind.label,
      isCoded: ind.isCoded,
      family: {
        classification: famParsed.classification,
        label: famParsed.label,
        narrative: famParsed.narrative,
        notes: famParsed.notes,
        questionCode: ind.familyCode || ind.code,
        responseId: familyResponse?._id?.toString() || null,
        responseCode: familyResponse?.responseCode || null,
        respondentType: familyResponse?.respondentType || "Family",
        respondentName: revealSensitive
          ? familyResponse?.respondentName || family.householdHeadName || ""
          : maskName(familyResponse?.respondentName || family.householdHeadName || ""),
        submittedAt: familyResponse?.submittedAt || null,
      },
      asha: {
        classification: ashaParsed.classification,
        label: ashaParsed.label,
        narrative: ashaParsed.narrative,
        notes: ashaParsed.notes,
        questionCode: ind.ashaCode || ind.code,
        ashaId: ashaStakeholder?._id?.toString() || null,
        ashaName: ashaStakeholder?.fullName || null,
        responseId: ashaResponse?._id?.toString() || null,
        responseCode: ashaResponse?.responseCode || null,
        submittedAt: ashaResponse?.submittedAt || null,
      },
      facility: {
        classification: facilityAgg.classification,
        label: facilityAgg.label,
        staffCount: facilityAgg.staffCount,
        totalResponses: facilityAgg.totalResponses,
        breakdown: facilityAgg.breakdown,
        questionCode: ind.facilityCode || ind.code,
        staffDetails: staffEvidence,
      },
      doctorDetails,
      lightTouch: lightTouchResponse
        ? {
            classification: ltParsed.classification,
            label: ltParsed.label,
            narrative: ltParsed.narrative,
            responseId: lightTouchResponse._id?.toString() || null,
            responseCode: lightTouchResponse.responseCode || null,
          }
        : null,
      ...reviewMeta,
    };
  });
}

/**
 * Fetches dynamic Question Bank indicators for a project and round.
 */
async function loadDynamicIndicatorsForRound(projectId, roundId, responses = []) {
  const questions = await Question.find({
    project: projectId,
    status: { $ne: "archived" },
    category: { $in: ["family", "asha", "facility_staff", "light_touch", "doctor", "govt_official"] },
    $or: [{ rounds: roundId }, { rounds: { $size: 0 } }, { rounds: { $exists: false } }],
  })
    .select("category code indicator isCoded status rounds text")
    .lean();

  return {
    questions,
    indicators: deriveIndicatorsFromQuestions(questions, responses),
  };
}

/**
 * Derives indicators specifically for a standalone stakeholder category (e.g. govt_official, light_touch, doctor).
 */
function resolveIndicatorsForCategory(category, allQuestions, allIndicators, response) {
  const catQuestions = allQuestions.filter((q) => q.category === category);
  if (catQuestions.length > 0 && ["govt_official", "doctor", "light_touch"].includes(category)) {
    // Check if category questions map onto shared indicators or have their own codes (e.g. GO-1..5)
    const mapped = catQuestions.map((q) => {
      const parsed = parseQuestionIndicator(q);
      const qCode = String(q.code || "").trim().toUpperCase();
      const shared = allIndicators.find(
        (ind) =>
          ind.code === parsed.code ||
          ind.doctorCode === qCode ||
          ind.lightTouchCode === qCode ||
          ind.govtOfficialCode === qCode
      );
      return (
        shared || {
          code: parsed.code || qCode,
          label: parsed.label || qCode,
          isCoded: Boolean(q.isCoded),
          familyCode: null,
          ashaCode: null,
          facilityCode: null,
          doctorCode: category === "doctor" ? qCode : null,
          lightTouchCode: category === "light_touch" ? qCode : null,
          govtOfficialCode: category === "govt_official" ? qCode : null,
        }
      );
    });
    if (mapped.length > 0) return mapped;
  }

  // Fallback to response answers if no Question Bank match
  if (allIndicators.length > 0) return allIndicators;

  const ansList = response?.answers || [];
  return ansList.map((a) => {
    const qCode = String(a.questionCode || "").toUpperCase();
    return {
      code: qCode,
      label: a.questionTextSnapshot?.en || qCode,
      isCoded: true,
      familyCode: null,
      ashaCode: null,
      facilityCode: null,
      doctorCode: qCode,
      lightTouchCode: qCode,
      govtOfficialCode: qCode,
    };
  });
}

function getSourceQuestionCodeForCategory(ind, category) {
  if (category === "asha") return ind.ashaCode || ind.code;
  if (category === "facility_staff") return ind.facilityCode || ind.code;
  if (category === "light_touch") return ind.lightTouchCode || ind.familyCode || ind.code;
  if (category === "doctor") return ind.doctorCode || ind.facilityCode || ind.code;
  if (category === "govt_official") return ind.govtOfficialCode || ind.code;
  return ind.familyCode || ind.code;
}

/**
 * Fetches the full Indicator Triangulation Review Matrix for Families, Doctors, or Other Stakeholders.
 */
export async function getIndicatorReviewMatrix(
  {
    viewMode = "families", // "families" | "doctors" | "stakeholders"
    projectId = "",
    surveyRoundId = "",
    facilityId = "",
    villageId = "",
    familyId = "",
    category = "",
    finalStatus = "",
    overrideFilter = "all",
    indicatorScope = "core", // "core" (isCoded) | "all"
    search = "",
    revealSensitive = false,
    page = 1,
    limit = 10,
  } = {},
  actor = null
) {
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

  const emptyResponse = (extraCtx = {}) => ({
    success: true,
    viewMode,
    context: {
      project: null,
      surveyRound: null,
      projects: [],
      rounds: [],
      facilities: [],
      villages: [],
      indicatorCounts: { coded: 0, total: 0 },
      tabCounts: { families: 0, doctors: 0, stakeholders: 0 },
      ...extraCtx,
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
    pagination: { total: 0, page: 1, limit, totalPages: 1 },
  });

  if (!selectedProject) return emptyResponse();

  const projObjId = selectedProject._id;

  const rounds = await SurveyRound.find({ project: projObjId })
    .select("name code targetTiming status")
    .sort({ createdAt: 1 })
    .lean();

  let selectedRound = null;
  if (surveyRoundId && mongoose.Types.ObjectId.isValid(surveyRoundId)) {
    selectedRound = rounds.find((r) => r._id.toString() === surveyRoundId) || null;
  }
  if (!selectedRound && rounds.length > 0) {
    selectedRound = rounds.find((r) => r.status === "active") || rounds[0];
  }

  if (!selectedRound) {
    return emptyResponse({
      project: { id: projObjId.toString(), name: selectedProject.name, code: selectedProject.code },
      projects: activeProjects.map((p) => ({ id: p._id.toString(), name: p.name, code: p.code })),
    });
  }

  const roundObjId = selectedRound._id;

  const familyQuery = { project: projObjId, status: { $ne: "inactive" } };
  if (familyId && mongoose.Types.ObjectId.isValid(familyId)) {
    familyQuery._id = new mongoose.Types.ObjectId(familyId);
  }
  if (facilityId && mongoose.Types.ObjectId.isValid(facilityId)) {
    familyQuery.facility = new mongoose.Types.ObjectId(facilityId);
  }
  if (villageId && mongoose.Types.ObjectId.isValid(villageId)) {
    familyQuery.village = new mongoose.Types.ObjectId(villageId);
  }

  const doctorInterviewQuery = {
    project: projObjId,
    $or: [{ surveyRound: roundObjId }, { surveyRound: null }],
  };
  if (facilityId && mongoose.Types.ObjectId.isValid(facilityId)) {
    doctorInterviewQuery.facility = new mongoose.Types.ObjectId(facilityId);
  }

  const [
    families,
    allProjFamilies,
    allAshas,
    allResponses,
    doctorInterviews,
    existingReviews,
  ] = await Promise.all([
    Family.find(familyQuery)
      .populate("facility", "name code facilityType")
      .populate("village", "name code")
      .populate("mandal", "name code")
      .populate("asha", "fullName designation facilityId villageId")
      .populate("ashas", "fullName designation facilityId villageId")
      .populate("doctor", "fullName designation facilityId")
      .sort({ familyCode: 1 })
      .lean(),
    Family.find({ project: projObjId, status: { $ne: "inactive" } })
      .populate("facility", "name code facilityType")
      .populate("village", "name code")
      .select("familyCode householdHeadName facility village doctor asha")
      .lean(),
    Stakeholder.find({
      projectId: projObjId,
      stakeholderType: "asha",
      status: "active",
    })
      .select("fullName designation facilityId villageId mandalId")
      .lean(),
    SurveyResponse.find({
      project: projObjId,
      surveyRound: roundObjId,
      status: { $in: ["submitted", "amended"] },
    })
      .populate("stakeholder", "fullName designation stakeholderType facilityId villageId")
      .populate("family", "familyCode householdHeadName facility village")
      .lean(),
    DoctorInterview.find(doctorInterviewQuery)
      .populate("doctor", "fullName designation stakeholderType facilityId")
      .populate("facility", "name code facilityType")
      .populate("mandal", "name code")
      .populate("linkedFamilies", "familyCode householdHeadName village facility")
      .sort({ interviewCode: 1 })
      .lean(),
    IndicatorReview.find({
      project: projObjId,
      surveyRound: roundObjId,
    })
      .populate("reviewedBy", "name email")
      .populate("overriddenBy", "name email")
      .populate("history.changedBy", "name email")
      .lean(),
  ]);

  const { questions: allQuestions, indicators: allIndicators } =
    await loadDynamicIndicatorsForRound(projObjId, roundObjId, allResponses);
  const codedIndicators = allIndicators.filter((i) => i.isCoded);
  const indicators =
    indicatorScope === "all"
      ? allIndicators
      : codedIndicators.length > 0
      ? codedIndicators
      : allIndicators;

  if (revealSensitive && actor) {
    await logAudit({
      actor,
      entityType: "IndicatorReview",
      entityId: roundObjId,
      action: "INSPECT",
      after: {
        action: "REVEAL_PII_TRIANGULATION",
        viewMode,
        projectCode: selectedProject.code,
        roundCode: selectedRound.code,
      },
    });
  }

  // Index responses
  const familyRespMap = new Map();
  const lightTouchRespMap = new Map();
  const ashaRespMap = new Map();
  const facilityStaffRespMap = new Map(); // facilityId -> SurveyResponse[]
  const doctorRespByStakeholderMap = new Map(); // stakeholderId -> SurveyResponse
  const stakeholderResponsesList = [];

  for (const resp of allResponses) {
    if (resp.category === "family" && resp.family) {
      const fKey = getIdString(resp.family);
      familyRespMap.set(fKey, pickLatestResponse(familyRespMap.get(fKey), resp));
    } else if (resp.category === "light_touch") {
      if (resp.family) {
        const fKey = getIdString(resp.family);
        lightTouchRespMap.set(fKey, pickLatestResponse(lightTouchRespMap.get(fKey), resp));
      }
      stakeholderResponsesList.push(resp);
    } else if (resp.category === "asha" && resp.stakeholder) {
      const sKey = getIdString(resp.stakeholder);
      ashaRespMap.set(sKey, pickLatestResponse(ashaRespMap.get(sKey), resp));
      stakeholderResponsesList.push(resp);
    } else if (resp.category === "facility_staff" && resp.stakeholder) {
      const sId = getIdString(resp.stakeholder);
      const facKey = getIdString(resp.stakeholder.facilityId || resp.stakeholder.facility);
      if (facKey) {
        if (!facilityStaffRespMap.has(facKey)) facilityStaffRespMap.set(facKey, []);
        facilityStaffRespMap.get(facKey).push(resp);
      }
      if (resp.stakeholder.stakeholderType === "doctor") {
        doctorRespByStakeholderMap.set(
          sId,
          pickLatestResponse(doctorRespByStakeholderMap.get(sId), resp)
        );
      }
      stakeholderResponsesList.push(resp);
    } else if (resp.category === "doctor") {
      if (resp.stakeholder) {
        const sId = getIdString(resp.stakeholder);
        doctorRespByStakeholderMap.set(
          sId,
          pickLatestResponse(doctorRespByStakeholderMap.get(sId), resp)
        );
      }
      stakeholderResponsesList.push(resp);
    } else if (resp.category === "govt_official") {
      stakeholderResponsesList.push(resp);
    }
  }

  for (const [facKey, list] of facilityStaffRespMap.entries()) {
    const byStaff = new Map();
    for (const resp of list) {
      const sId = getIdString(resp.stakeholder);
      byStaff.set(sId, pickLatestResponse(byStaff.get(sId), resp));
    }
    facilityStaffRespMap.set(facKey, Array.from(byStaff.values()));
  }

  // Index IndicatorReviews by `${entityType}:${entityId}` -> Map(indicatorCode -> rev)
  const reviewsByEntity = new Map();
  for (const rev of existingReviews) {
    const eType = rev.entityType || "family";
    const eId = getIdString(rev.entityId || rev.family);
    if (!eId) continue;
    const key = `${eType}:${eId}`;
    if (!reviewsByEntity.has(key)) reviewsByEntity.set(key, new Map());
    reviewsByEntity.get(key).set(rev.indicatorCode, rev);
  }

  // Build facility & village dropdown options
  const facilityMap = new Map();
  const villageMap = new Map();
  for (const fam of allProjFamilies) {
    if (fam.facility?._id) {
      facilityMap.set(fam.facility._id.toString(), {
        id: fam.facility._id.toString(),
        name: fam.facility.name,
        code: fam.facility.code,
        facilityType: fam.facility.facilityType,
      });
    }
    if (fam.village?._id) {
      villageMap.set(fam.village._id.toString(), {
        id: fam.village._id.toString(),
        name: fam.village.name,
        code: fam.village.code,
      });
    }
  }
  for (const docInt of doctorInterviews) {
    if (docInt.facility?._id) {
      facilityMap.set(docInt.facility._id.toString(), {
        id: docInt.facility._id.toString(),
        name: docInt.facility.name,
        code: docInt.facility.code,
        facilityType: docInt.facility.facilityType,
      });
    }
  }

  // Build doctor lookup per family & per facility
  const doctorsByFamilyId = new Map();
  const doctorsByFacilityId = new Map();
  for (const docInt of doctorInterviews) {
    const docId = getIdString(docInt.doctor);
    const linkedResp = docId ? doctorRespByStakeholderMap.get(docId) || null : null;
    const doctorName = docInt.doctor?.fullName || "Medical Officer";
    const designation = docInt.doctor?.designation || "Doctor";
    const facId = getIdString(docInt.facility);

    const baseObj = {
      interview: docInt,
      response: linkedResp,
      doctorName,
      designation,
    };

    if (facId) {
      if (!doctorsByFacilityId.has(facId)) doctorsByFacilityId.set(facId, []);
      doctorsByFacilityId.get(facId).push(baseObj);
    }

    const assessmentByFam = new Map();
    for (const fa of docInt.familyAssessments || []) {
      const fId = getIdString(fa.familyId);
      if (fId) assessmentByFam.set(fId, fa);
    }

    for (const lf of docInt.linkedFamilies || []) {
      const lfId = getIdString(lf);
      if (!lfId) continue;
      if (!doctorsByFamilyId.has(lfId)) doctorsByFamilyId.set(lfId, []);
      doctorsByFamilyId.get(lfId).push({
        ...baseObj,
        familyAssessment: assessmentByFam.get(lfId) || null,
      });
    }
  }

  // Count tabs dynamically across current project/round/facility scope
  const filteredStakeholderResponsesForCount = stakeholderResponsesList.filter((r) => {
    if (facilityId && mongoose.Types.ObjectId.isValid(facilityId)) {
      const rFac = getIdString(r.stakeholder?.facilityId || r.family?.facility);
      if (rFac !== facilityId) return false;
    }
    return true;
  });

  const tabCounts = {
    families: families.length,
    doctors: doctorInterviews.length,
    stakeholders: filteredStakeholderResponsesForCount.length,
  };

  const searchTerm = search.trim().toLowerCase();
  const summary = {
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
  };

  const applyRowFilters = (rows) => {
    for (const row of rows) {
      summary.totalRows += 1;
      if (row.isReviewed) summary.reviewedCount += 1;
      else summary.pendingReviewCount += 1;
      if (row.isOverridden) summary.overriddenCount += 1;
      if (summary.statusCounts[row.finalStatus] !== undefined) {
        summary.statusCounts[row.finalStatus] += 1;
      }
    }

    return rows.filter((row) => {
      if (finalStatus && row.finalStatus !== finalStatus) return false;
      if (overrideFilter === "pending_review" && row.isReviewed) return false;
      if (overrideFilter === "reviewed" && !row.isReviewed) return false;
      if (overrideFilter === "overridden" && !row.isOverridden) return false;
      if (overrideFilter === "not_overridden" && row.isOverridden) return false;
      if (
        overrideFilter === "needs_attention" &&
        !["conflicting", "reported_only", "missing_insufficient"].includes(row.finalStatus)
      ) {
        return false;
      }
      return true;
    });
  };

  let entityGroups = [];

  if (viewMode === "doctors") {
    // --- DOCTORS VIEW ---
    const familiesByFacility = new Map();
    for (const fam of allProjFamilies) {
      const fId = getIdString(fam.facility);
      if (!fId) continue;
      if (!familiesByFacility.has(fId)) familiesByFacility.set(fId, []);
      familiesByFacility.get(fId).push(fam);
    }

    for (const docInt of doctorInterviews) {
      const docIntId = docInt._id.toString();
      const docStakeholderId = getIdString(docInt.doctor);
      const docName = docInt.doctor?.fullName || "Medical Officer";
      const docDesig = docInt.doctor?.designation || "Doctor";
      const facIdStr = getIdString(docInt.facility);

      if (searchTerm) {
        const hay = [
          docInt.interviewCode,
          docName,
          docDesig,
          docInt.facility?.name,
          docInt.mandal?.name,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(searchTerm)) continue;
      }

      const docSurveyResp = docStakeholderId
        ? doctorRespByStakeholderMap.get(docStakeholderId) || null
        : null;
      const docInterviewAnsMap = buildAnswerMap(docInt);
      const docSurveyAnsMap = buildAnswerMap(docSurveyResp);

      // Linked families (fallback to catchment families at the same facility)
      const targetFamilies =
        Array.isArray(docInt.linkedFamilies) && docInt.linkedFamilies.length > 0
          ? docInt.linkedFamilies
          : familiesByFacility.get(facIdStr) || [];

      const facilityPeers = (facilityStaffRespMap.get(facIdStr) || []).filter(
        (r) => getIdString(r.stakeholder) !== docStakeholderId
      );
      const facilityAshas = allAshas.filter(
        (a) => getIdString(a.facilityId || a.facility) === facIdStr
      );

      const reviewByCode = reviewsByEntity.get(`doctor_interview:${docIntId}`) || new Map();

      const rows = indicators.map((ind) => {
        // Doctor answer: prefer dedicated doctor answer, else facility_staff G-C* answer on doctor's response
        const docQCode = ind.doctorCode || ind.facilityCode || ind.code;
        const fromInt = resolveAnswerWithCoding(docInt, docQCode, docInterviewAnsMap);
        const docParsed =
          fromInt.classification !== "missing"
            ? fromInt
            : resolveAnswerWithCoding(
                docSurveyResp,
                ind.facilityCode || ind.code,
                docSurveyAnsMap
              );

        // Linked families combined evidence
        const famEntries = targetFamilies.map((tf) => {
          const tfId = getIdString(tf);
          const fResp = familyRespMap.get(tfId);
          const parsed = resolveAnswerWithCoding(fResp, ind.familyCode);
          return {
            familyId: tfId,
            familyCode: tf.familyCode || "",
            responseId: fResp?._id?.toString() || null,
            responseCode: fResp?.responseCode || null,
            ...parsed,
          };
        });
        const famAgg = aggregateFacilityClassifications(famEntries);

        // Corroborating facility peers + ASHAs
        const peerEntries = [];
        for (const pResp of facilityPeers) {
          const parsed = resolveAnswerWithCoding(pResp, ind.facilityCode);
          peerEntries.push({
            staffName: pResp.stakeholder?.fullName || pResp.respondentName || "Staff",
            designation: pResp.stakeholder?.designation || "Facility Staff",
            responseId: pResp._id.toString(),
            responseCode: pResp.responseCode,
            ...parsed,
          });
        }
        for (const asha of facilityAshas) {
          const aResp = ashaRespMap.get(asha._id.toString());
          if (!aResp) continue;
          const parsed = resolveAnswerWithCoding(aResp, ind.ashaCode);
          peerEntries.push({
            staffName: asha.fullName,
            designation: "ASHA",
            responseId: aResp._id.toString(),
            responseCode: aResp.responseCode,
            ...parsed,
          });
        }
        const peerAgg = aggregateFacilityClassifications(peerEntries);

        const automaticStatus = computeAutomaticVerificationStatus(
          docParsed.classification,
          famAgg.classification,
          peerAgg.classification
        );

        const reviewMeta = mapReviewMetadata(reviewByCode.get(ind.code), automaticStatus);

        return {
          indicatorCode: ind.code,
          indicatorLabel: ind.label,
          isCoded: ind.isCoded,
          primarySource: {
            roleLabel: "Doctor",
            classification: docParsed.classification,
            label: docParsed.label,
            narrative: docParsed.narrative,
            notes: docParsed.notes,
            questionCode: docQCode,
            responseId: docSurveyResp?._id?.toString() || null,
            responseCode: docSurveyResp?.responseCode || docInt.interviewCode,
            personName: docName,
          },
          secondarySource: {
            roleLabel: "Linked Families",
            classification: famAgg.classification,
            label: famAgg.label,
            count: famAgg.staffCount,
            totalCount: targetFamilies.length,
            details: famEntries,
          },
          tertiarySource: {
            roleLabel: "Facility / ASHA",
            classification: peerAgg.classification,
            label: peerAgg.label,
            count: peerAgg.staffCount,
            totalCount: peerEntries.length,
            details: peerEntries,
          },
          ...reviewMeta,
        };
      });

      const filteredRows = applyRowFilters(rows);
      if (filteredRows.length === 0) continue;

      summary.totalEntities += 1;

      entityGroups.push({
        entityType: "doctor_interview",
        entityId: docIntId,
        code: docInt.interviewCode,
        title: docName,
        subtitle: docDesig,
        facility: docInt.facility
          ? {
              id: docInt.facility._id.toString(),
              name: docInt.facility.name,
              code: docInt.facility.code,
              facilityType: docInt.facility.facilityType,
            }
          : null,
        mandal: docInt.mandal
          ? { id: docInt.mandal._id.toString(), name: docInt.mandal.name }
          : null,
        interviewStatus: docInt.status,
        interviewDate: docInt.interviewDate,
        linkedFamiliesCount: targetFamilies.length,
        familyAssessmentsCount: (docInt.familyAssessments || []).length,
        generalNotes: docInt.notes || docInt.completionNotes || docInt.generalNotes || "",
        hasResponse: Boolean(docSurveyResp || (docInt.answers && docInt.answers.length > 0)),
        responseId: docSurveyResp?._id?.toString() || null,
        responseCode: docSurveyResp?.responseCode || null,
        rows: filteredRows,
      });
    }
  } else if (viewMode === "stakeholders") {
    // --- OTHER STAKEHOLDERS VIEW (ASHA, Facility Staff, Govt Official, Light-Touch) ---
    const familiesByFacility = new Map();
    for (const fam of allProjFamilies) {
      const fId = getIdString(fam.facility);
      if (!fId) continue;
      if (!familiesByFacility.has(fId)) familiesByFacility.set(fId, []);
      familiesByFacility.get(fId).push(fam);
    }

    for (const resp of stakeholderResponsesList) {
      if (category && resp.category !== category) continue;

      const respId = resp._id.toString();
      const facIdStr = getIdString(resp.stakeholder?.facilityId || resp.family?.facility);
      if (facilityId && mongoose.Types.ObjectId.isValid(facilityId) && facIdStr !== facilityId) {
        continue;
      }

      const personName =
        resp.stakeholder?.fullName ||
        (resp.family ? `${resp.family.familyCode} (Light-Touch)` : "") ||
        (revealSensitive ? resp.respondentName : maskName(resp.respondentName)) ||
        "Stakeholder";
      const designation = resp.stakeholder?.designation || resp.respondentType || resp.category;

      if (searchTerm) {
        const hay = [resp.responseCode, resp.category, personName, designation, resp.family?.familyCode]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(searchTerm)) continue;
      }

      const respIndicators = resolveIndicatorsForCategory(
        resp.category,
        allQuestions,
        indicators,
        resp
      );
      const ansMap = buildAnswerMap(resp);
      const facFamilies = resp.family
        ? [resp.family]
        : familiesByFacility.get(facIdStr) || [];
      const facObj = facIdStr ? facilityMap.get(facIdStr) || null : null;
      const reviewByCode = reviewsByEntity.get(`stakeholder_response:${respId}`) || new Map();

      const rows = respIndicators.map((ind) => {
        const qCode = getSourceQuestionCodeForCategory(ind, resp.category);
        const parsed = resolveAnswerWithCoding(resp, qCode, ansMap);

        // Corroborate against catchment families & facility peers
        const famEntries = facFamilies.map((tf) => {
          const fResp = familyRespMap.get(getIdString(tf));
          return {
            familyCode: tf.familyCode || "",
            responseId: fResp?._id?.toString() || null,
            responseCode: fResp?.responseCode || null,
            ...resolveAnswerWithCoding(fResp, ind.familyCode),
          };
        });
        const famAgg = aggregateFacilityClassifications(famEntries);

        const peerEntries = (facilityStaffRespMap.get(facIdStr) || [])
          .filter((r) => r._id.toString() !== respId)
          .map((r) => {
            const pAns = ind.facilityCode ? buildAnswerMap(r).get(ind.facilityCode) : null;
            return {
              staffName: r.stakeholder?.fullName || r.respondentName || "Staff",
              designation: r.stakeholder?.designation || "Staff",
              responseId: r._id.toString(),
              responseCode: r.responseCode,
              ...parseAnswerClassification(pAns?.value),
            };
          });
        const peerAgg = aggregateFacilityClassifications(peerEntries);

        const automaticStatus = computeAutomaticVerificationStatus(
          parsed.classification,
          famAgg.classification,
          peerAgg.classification
        );

        const reviewMeta = mapReviewMetadata(reviewByCode.get(ind.code), automaticStatus);

        return {
          indicatorCode: ind.code,
          indicatorLabel: ind.label,
          isCoded: ind.isCoded,
          primarySource: {
            roleLabel: resp.category.replace(/_/g, " "),
            classification: parsed.classification,
            label: parsed.label,
            narrative: parsed.narrative,
            notes: parsed.notes,
            questionCode: qCode,
            responseId: respId,
            responseCode: resp.responseCode,
            personName,
          },
          secondarySource: {
            roleLabel: "Catchment Families",
            classification: famAgg.classification,
            label: famAgg.label,
            count: famAgg.staffCount,
            totalCount: facFamilies.length,
            details: famEntries,
          },
          tertiarySource: {
            roleLabel: "Facility Peers",
            classification: peerAgg.classification,
            label: peerAgg.label,
            count: peerAgg.staffCount,
            totalCount: peerEntries.length,
            details: peerEntries,
          },
          ...reviewMeta,
        };
      });

      const filteredRows = applyRowFilters(rows);
      if (filteredRows.length === 0) continue;

      summary.totalEntities += 1;

      entityGroups.push({
        entityType: "stakeholder_response",
        entityId: respId,
        code: resp.responseCode,
        category: resp.category,
        title: personName,
        subtitle: designation,
        facility: facObj,
        submittedAt: resp.submittedAt,
        hasResponse: true,
        responseId: respId,
        responseCode: resp.responseCode,
        rows: filteredRows,
      });
    }
  } else {
    // --- FAMILIES VIEW (Default Triangulation Matrix + Linked Doctor & Light-Touch Context) ---
    for (const fam of families) {
      const fId = fam._id.toString();
      const ashaStakeholder = resolveFamilyAsha(fam, allAshas, ashaRespMap);

      if (searchTerm) {
        const hay = [
          fam.familyCode,
          fam.householdHeadName,
          fam.facility?.name,
          fam.village?.name,
          fam.mandal?.name,
          ashaStakeholder?.fullName,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(searchTerm)) continue;
      }

      const familyResponse = familyRespMap.get(fId) || null;
      const lightTouchResponse = lightTouchRespMap.get(fId) || null;
      const ashaResponse = ashaStakeholder ? ashaRespMap.get(ashaStakeholder._id.toString()) || null : null;
      const facIdStr = getIdString(fam.facility);
      const facilityStaffResponses = facIdStr ? facilityStaffRespMap.get(facIdStr) || [] : [];
      const reviewByCode = reviewsByEntity.get(`family:${fId}`) || new Map();

      // Match DoctorInterviews linked explicitly to this family OR at this family's facility
      const explicitDoctors = doctorsByFamilyId.get(fId) || [];
      const facilityDoctors = facIdStr ? doctorsByFacilityId.get(facIdStr) || [] : [];
      const doctorLinks = explicitDoctors.length > 0 ? explicitDoctors : facilityDoctors;

      const rows = buildFamilyIndicatorRows({
        family: fam,
        familyResponse,
        ashaStakeholder,
        ashaResponse,
        facilityStaffResponses,
        doctorLinks,
        lightTouchResponse,
        reviewByCode,
        indicators,
        revealSensitive,
      });

      const filteredRows = applyRowFilters(rows);
      if (filteredRows.length === 0) continue;

      summary.totalEntities += 1;
      summary.totalFamilies += 1;

      entityGroups.push({
        entityType: "family",
        entityId: fId,
        familyId: fId,
        familyCode: fam.familyCode,
        householdHeadName: revealSensitive
          ? fam.householdHeadName
          : maskName(fam.householdHeadName),
        facility: fam.facility
          ? {
              id: fam.facility._id.toString(),
              name: fam.facility.name,
              code: fam.facility.code,
              facilityType: fam.facility.facilityType,
            }
          : null,
        village: fam.village
          ? {
              id: fam.village._id.toString(),
              name: fam.village.name,
              code: fam.village.code,
            }
          : null,
        mandal: fam.mandal
          ? {
              id: fam.mandal._id.toString(),
              name: fam.mandal.name,
            }
          : null,
        asha: ashaStakeholder
          ? {
              id: ashaStakeholder._id.toString(),
              name: ashaStakeholder.fullName,
              designation: ashaStakeholder.designation || "ASHA",
            }
          : null,
        hasFamilyResponse: Boolean(familyResponse),
        hasAshaResponse: Boolean(ashaResponse),
        hasDoctorContext: doctorLinks.length > 0,
        doctorCount: doctorLinks.length,
        hasLightTouch: Boolean(lightTouchResponse),
        facilityStaffCount: facilityStaffResponses.length,
        rows: filteredRows,
      });
    }

    entityGroups.sort((a, b) => {
      const aHas = a.hasFamilyResponse ? 1 : 0;
      const bHas = b.hasFamilyResponse ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      return a.familyCode.localeCompare(b.familyCode);
    });
  }

  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 10));
  const safePage = Math.max(1, Number(page) || 1);
  const total = entityGroups.length;
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const clampedPage = Math.min(safePage, totalPages);
  const startIdx = (clampedPage - 1) * safeLimit;
  const pagedItems = entityGroups.slice(startIdx, startIdx + safeLimit);

  return {
    success: true,
    viewMode,
    context: {
      project: {
        id: projObjId.toString(),
        name: selectedProject.name,
        code: selectedProject.code,
      },
      surveyRound: {
        id: roundObjId.toString(),
        name: selectedRound.name,
        code: selectedRound.code,
        targetTiming: selectedRound.targetTiming || "",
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
      facilities: Array.from(facilityMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
      villages: Array.from(villageMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
      indicatorCounts: {
        coded: codedIndicators.length,
        total: allIndicators.length,
      },
      tabCounts,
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
 * Recomputes live automatic status for a single entity + indicator tuple.
 */
async function recomputeSingleAutomaticStatus({
  projectId,
  surveyRoundId,
  entityType = "family",
  entityId,
  indicatorCode,
}) {
  const [allResponses, allQuestionsResult] = await Promise.all([
    SurveyResponse.find({
      project: projectId,
      surveyRound: surveyRoundId,
      status: { $in: ["submitted", "amended"] },
    })
      .populate("stakeholder", "fullName designation stakeholderType facilityId villageId")
      .lean(),
    loadDynamicIndicatorsForRound(projectId, surveyRoundId, []),
  ]);

  const dynamicIndicators =
    allQuestionsResult.indicators.length > 0
      ? allQuestionsResult.indicators
      : (await loadDynamicIndicatorsForRound(projectId, surveyRoundId, allResponses)).indicators;

  if (entityType === "doctor_interview") {
    const docInt = await DoctorInterview.findById(entityId)
      .populate("doctor", "fullName designation facilityId")
      .populate("linkedFamilies", "familyCode facility")
      .lean();
    if (!docInt) {
      const err = new Error("Doctor interview not found");
      err.statusCode = 404;
      throw err;
    }

    const indicator = dynamicIndicators.find((i) => i.code === indicatorCode);
    if (!indicator) {
      const err = new Error(`Indicator ${indicatorCode} not found in project questionnaire.`);
      err.statusCode = 400;
      throw err;
    }

    const docStakeholderId = getIdString(docInt.doctor);
    const facId = getIdString(docInt.facility);
    const docResp = allResponses.find(
      (r) =>
        getIdString(r.stakeholder) === docStakeholderId &&
        ["doctor", "facility_staff"].includes(r.category)
    );
    const docQCode = indicator.doctorCode || indicator.facilityCode || indicator.code;
    const fromInt = resolveAnswerWithCoding(docInt, docQCode);
    const docCls =
      fromInt.classification !== "missing"
        ? fromInt.classification
        : resolveAnswerWithCoding(docResp, indicator.facilityCode || indicator.code).classification;

    const targetFamIds =
      docInt.linkedFamilies?.length > 0
        ? docInt.linkedFamilies.map((f) => getIdString(f))
        : (await Family.find({ project: projectId, facility: facId }).select("_id").lean()).map((f) =>
            f._id.toString()
          );

    const famEntries = targetFamIds.map((fId) => {
      const fResp = allResponses.find(
        (r) => r.category === "family" && getIdString(r.family) === fId
      );
      return resolveAnswerWithCoding(fResp, indicator.familyCode);
    });
    const famCls = aggregateFacilityClassifications(famEntries).classification;

    const peerEntries = allResponses
      .filter(
        (r) =>
          ["facility_staff", "asha"].includes(r.category) &&
          getIdString(r.stakeholder) !== docStakeholderId &&
          getIdString(r.stakeholder?.facilityId) === facId
      )
      .map((r) => {
        const qC = r.category === "asha" ? indicator.ashaCode : indicator.facilityCode;
        return resolveAnswerWithCoding(r, qC);
      });
    const peerCls = aggregateFacilityClassifications(peerEntries).classification;

    return {
      entityCode: docInt.interviewCode,
      automaticStatus: computeAutomaticVerificationStatus(docCls, famCls, peerCls),
      extraRefs: {
        doctorInterview: docInt._id,
        stakeholder: docInt.doctor?._id || docInt.doctor || null,
        surveyResponse: docResp?._id || null,
      },
    };
  }

  if (entityType === "stakeholder_response") {
    const resp = await SurveyResponse.findById(entityId)
      .populate("stakeholder", "fullName facilityId")
      .populate("family", "familyCode facility")
      .lean();
    if (!resp) {
      const err = new Error("Survey response not found");
      err.statusCode = 404;
      throw err;
    }

    const respIndicators = resolveIndicatorsForCategory(
      resp.category,
      allQuestionsResult.questions,
      dynamicIndicators,
      resp
    );
    const indicator = respIndicators.find((i) => i.code === indicatorCode);
    if (!indicator) {
      const err = new Error(`Indicator ${indicatorCode} not found in questionnaire.`);
      err.statusCode = 400;
      throw err;
    }

    const qCode = getSourceQuestionCodeForCategory(indicator, resp.category);
    const primaryCls = resolveAnswerWithCoding(resp, qCode).classification;
    const facId = getIdString(resp.stakeholder?.facilityId || resp.family?.facility);

    const famEntries = resp.family
      ? [
          resolveAnswerWithCoding(
            allResponses.find(
              (r) => r.category === "family" && getIdString(r.family) === getIdString(resp.family)
            ),
            indicator.familyCode
          ),
        ]
      : allResponses
          .filter(
            (r) =>
              r.category === "family" &&
              getIdString(r.family?.facility) === facId
          )
          .map((r) => resolveAnswerWithCoding(r, indicator.familyCode));
    const famCls = aggregateFacilityClassifications(famEntries).classification;

    const peerEntries = allResponses
      .filter(
        (r) =>
          r.category === "facility_staff" &&
          r._id.toString() !== entityId &&
          getIdString(r.stakeholder?.facilityId) === facId
      )
      .map((r) => resolveAnswerWithCoding(r, indicator.facilityCode));
    const peerCls = aggregateFacilityClassifications(peerEntries).classification;

    return {
      entityCode: resp.responseCode,
      automaticStatus: computeAutomaticVerificationStatus(primaryCls, famCls, peerCls),
      extraRefs: {
        surveyResponse: resp._id,
        stakeholder: resp.stakeholder?._id || resp.stakeholder || null,
      },
    };
  }

  // Default: family
  const family = await Family.findById(entityId).lean();
  if (!family) {
    const err = new Error("Family not found");
    err.statusCode = 404;
    throw err;
  }

  const indicator = dynamicIndicators.find((i) => i.code === indicatorCode);
  if (!indicator) {
    const err = new Error(`Indicator ${indicatorCode} not found in project questionnaire.`);
    err.statusCode = 400;
    throw err;
  }

  const allAshas = await Stakeholder.find({
    projectId,
    stakeholderType: "asha",
    status: "active",
  })
    .select("fullName designation facilityId villageId")
    .lean();

  const ashaRespMap = new Map();
  let familyResponse = null;
  const facilityByStaff = new Map();

  for (const resp of allResponses) {
    if (resp.category === "family" && getIdString(resp.family) === entityId) {
      familyResponse = pickLatestResponse(familyResponse, resp);
    } else if (resp.category === "asha" && resp.stakeholder) {
      const sKey = getIdString(resp.stakeholder);
      ashaRespMap.set(sKey, pickLatestResponse(ashaRespMap.get(sKey), resp));
    } else if (resp.category === "facility_staff" && resp.stakeholder) {
      const facKey = getIdString(resp.stakeholder.facilityId || resp.stakeholder.facility);
      if (facKey && facKey === getIdString(family.facility)) {
        const sId = getIdString(resp.stakeholder);
        facilityByStaff.set(sId, pickLatestResponse(facilityByStaff.get(sId), resp));
      }
    }
  }

  const ashaStakeholder = resolveFamilyAsha(family, allAshas, ashaRespMap);
  const ashaResponse = ashaStakeholder ? ashaRespMap.get(ashaStakeholder._id.toString()) || null : null;

  const famCls = resolveAnswerWithCoding(familyResponse, indicator.familyCode).classification;
  const ashaCls = resolveAnswerWithCoding(ashaResponse, indicator.ashaCode).classification;
  const facCls = aggregateFacilityClassifications(
    Array.from(facilityByStaff.values()).map((resp) =>
      resolveAnswerWithCoding(resp, indicator.facilityCode)
    )
  ).classification;

  return {
    entityCode: family.familyCode,
    automaticStatus: computeAutomaticVerificationStatus(famCls, ashaCls, facCls),
    extraRefs: {
      family: family._id,
    },
  };
}

/**
 * Submits an initial Review OR saves a subsequent Override for any entity (Family, DoctorInterview, StakeholderResponse).
 */
export async function saveIndicatorOverride(
  {
    projectId,
    surveyRoundId,
    entityType = "family",
    entityId = "",
    familyId = "",
    indicatorCode,
    finalStatus,
    reason = "",
    notes = "",
  },
  actor
) {
  await connectToDatabase();

  const resolvedEntityType = REVIEW_ENTITY_TYPES.includes(entityType) ? entityType : "family";
  const resolvedEntityId = entityId || familyId;

  if (
    !mongoose.Types.ObjectId.isValid(projectId) ||
    !mongoose.Types.ObjectId.isValid(surveyRoundId) ||
    !mongoose.Types.ObjectId.isValid(resolvedEntityId)
  ) {
    const err = new Error("Valid projectId, surveyRoundId, and entityId are required.");
    err.statusCode = 400;
    throw err;
  }

  const normCode = String(indicatorCode || "").trim().toUpperCase();
  if (!normCode || !/^[A-Z0-9_-]+$/.test(normCode)) {
    const err = new Error("Invalid indicator code.");
    err.statusCode = 400;
    throw err;
  }

  if (!VERIFICATION_STATUS_VALUES.includes(finalStatus)) {
    const err = new Error("Invalid final verification status.");
    err.statusCode = 400;
    throw err;
  }

  const cleanReason = String(reason || "").trim();
  const cleanNotes = String(notes || "").trim();

  const { entityCode, automaticStatus, extraRefs } = await recomputeSingleAutomaticStatus({
    projectId,
    surveyRoundId,
    entityType: resolvedEntityType,
    entityId: resolvedEntityId,
    indicatorCode: normCode,
  });

  const existing = await IndicatorReview.findOne({
    project: projectId,
    surveyRound: surveyRoundId,
    entityType: resolvedEntityType,
    entityId: resolvedEntityId,
    indicatorCode: normCode,
  });

  const wasAlreadyReviewed = Boolean(
    existing && (existing.isReviewed !== false || existing.isOverridden)
  );
  const isConfirmingAutomaticReview =
    !wasAlreadyReviewed && finalStatus === automaticStatus;

  if (!isConfirmingAutomaticReview && cleanReason.length < 3) {
    const err = new Error("A clear reason (at least 3 characters) is required for an override.");
    err.statusCode = 400;
    throw err;
  }

  const previousStatus = wasAlreadyReviewed ? existing.finalStatus : automaticStatus;
  const now = new Date();
  const actorId = actor.id || actor._id;

  const actionType = isConfirmingAutomaticReview
    ? "review"
    : existing && existing.isOverridden
    ? "edit_override"
    : "override";

  const willOverride = !isConfirmingAutomaticReview;
  const effectiveReason =
    cleanReason || (isConfirmingAutomaticReview ? "Reviewed and confirmed automatic status" : "");

  const historyEntry = {
    action: actionType,
    previousStatus,
    newStatus: finalStatus,
    wasOverridden: willOverride,
    reason: effectiveReason,
    notes: cleanNotes,
    changedBy: actorId,
    changedAt: now,
  };

  let saved;
  if (existing) {
    existing.automaticStatus = automaticStatus;
    existing.finalStatus = finalStatus;
    existing.isReviewed = true;
    if (!existing.reviewedBy) {
      existing.reviewedBy = actorId;
      existing.reviewedAt = now;
    }
    existing.isOverridden = willOverride;
    existing.overrideReason = willOverride ? effectiveReason : "";
    existing.reviewerNotes = cleanNotes;
    if (willOverride) {
      existing.overriddenBy = actorId;
      existing.overriddenAt = now;
    }
    existing.history.push(historyEntry);
    saved = await existing.save();
  } else {
    saved = await IndicatorReview.create({
      project: projectId,
      surveyRound: surveyRoundId,
      entityType: resolvedEntityType,
      entityId: resolvedEntityId,
      ...extraRefs,
      indicatorCode: normCode,
      automaticStatus,
      finalStatus,
      isReviewed: true,
      reviewedBy: actorId,
      reviewedAt: now,
      isOverridden: willOverride,
      overrideReason: willOverride ? effectiveReason : "",
      reviewerNotes: cleanNotes,
      overriddenBy: willOverride ? actorId : null,
      overriddenAt: willOverride ? now : null,
      history: [historyEntry],
    });
  }

  await logAudit({
    actor,
    entityType: "IndicatorReview",
    entityId: saved._id,
    action: actionType.toUpperCase(),
    before: {
      reviewEntityType: resolvedEntityType,
      entityCode,
      indicatorCode: normCode,
      status: previousStatus,
    },
    after: {
      reviewEntityType: resolvedEntityType,
      entityCode,
      indicatorCode: normCode,
      automaticStatus,
      finalStatus,
      isOverridden: willOverride,
      reason: effectiveReason,
    },
  });

  return {
    success: true,
    action: actionType,
    item: saved.toObject(),
  };
}

/**
 * Resets a manual override back to the automatic triangulation status (while keeping reviewed state).
 */
export async function resetIndicatorOverride(
  {
    projectId,
    surveyRoundId,
    entityType = "family",
    entityId = "",
    familyId = "",
    indicatorCode,
    reason = "",
  },
  actor
) {
  await connectToDatabase();

  const resolvedEntityType = REVIEW_ENTITY_TYPES.includes(entityType) ? entityType : "family";
  const resolvedEntityId = entityId || familyId;

  if (
    !mongoose.Types.ObjectId.isValid(projectId) ||
    !mongoose.Types.ObjectId.isValid(surveyRoundId) ||
    !mongoose.Types.ObjectId.isValid(resolvedEntityId)
  ) {
    const err = new Error("Valid projectId, surveyRoundId, and entityId are required.");
    err.statusCode = 400;
    throw err;
  }

  const normCode = String(indicatorCode || "").trim().toUpperCase();
  const existing = await IndicatorReview.findOne({
    project: projectId,
    surveyRound: surveyRoundId,
    entityType: resolvedEntityType,
    entityId: resolvedEntityId,
    indicatorCode: normCode,
  });

  if (!existing || !existing.isOverridden) {
    const err = new Error("No active override found for this indicator.");
    err.statusCode = 404;
    throw err;
  }

  const { entityCode, automaticStatus } = await recomputeSingleAutomaticStatus({
    projectId,
    surveyRoundId,
    entityType: resolvedEntityType,
    entityId: resolvedEntityId,
    indicatorCode: normCode,
  });

  const previousStatus = existing.finalStatus;
  const cleanReason =
    String(reason || "").trim() || "Reverted override to automatic triangulation status";
  const now = new Date();
  const actorId = actor.id || actor._id;

  existing.automaticStatus = automaticStatus;
  existing.finalStatus = automaticStatus;
  existing.isReviewed = true;
  existing.isOverridden = false;
  existing.overrideReason = "";
  existing.reviewerNotes = "";
  existing.overriddenBy = null;
  existing.overriddenAt = null;
  existing.history.push({
    action: "reset_to_automatic",
    previousStatus,
    newStatus: automaticStatus,
    wasOverridden: false,
    reason: cleanReason,
    notes: "",
    changedBy: actorId,
    changedAt: now,
  });

  const saved = await existing.save();

  await logAudit({
    actor,
    entityType: "IndicatorReview",
    entityId: saved._id,
    action: "RESET_OVERRIDE",
    before: {
      reviewEntityType: resolvedEntityType,
      entityCode,
      indicatorCode: normCode,
      finalStatus: previousStatus,
    },
    after: {
      reviewEntityType: resolvedEntityType,
      entityCode,
      indicatorCode: normCode,
      finalStatus: automaticStatus,
      reason: cleanReason,
    },
  });

  return {
    success: true,
    item: saved.toObject(),
  };
}
