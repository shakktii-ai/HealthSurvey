import mongoose from "mongoose";

export const VERIFICATION_STATUS_VALUES = [
  "verified",
  "partially_verified",
  "reported_only",
  "conflicting",
  "missing_insufficient",
];

export const REVIEW_ENTITY_TYPES = [
  "family",
  "doctor_interview",
  "stakeholder_response",
];

const ReviewHistoryEntrySchema = new mongoose.Schema(
  {
    action: {
      type: String,
      enum: ["review", "override", "edit_override", "reset_to_automatic"],
      required: true,
    },
    previousStatus: {
      type: String,
      enum: VERIFICATION_STATUS_VALUES,
      required: true,
    },
    newStatus: {
      type: String,
      enum: VERIFICATION_STATUS_VALUES,
      required: true,
    },
    wasOverridden: {
      type: Boolean,
      default: false,
    },
    reason: {
      type: String,
      trim: true,
      default: "",
      maxlength: [1000, "Reason cannot exceed 1000 characters"],
    },
    notes: {
      type: String,
      trim: true,
      default: "",
      maxlength: [1000, "Notes cannot exceed 1000 characters"],
    },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    changedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const IndicatorReviewSchema = new mongoose.Schema(
  {
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: [true, "Project reference is required"],
      index: true,
    },
    surveyRound: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SurveyRound",
      required: [true, "Survey round reference is required"],
      index: true,
    },
    entityType: {
      type: String,
      enum: REVIEW_ENTITY_TYPES,
      default: "family",
      required: true,
      index: true,
    },
    entityId: {
      type: mongoose.Schema.Types.ObjectId,
      required: [true, "Entity reference is required"],
      index: true,
    },
    family: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Family",
      index: true,
    },
    doctorInterview: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DoctorInterview",
      index: true,
    },
    surveyResponse: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SurveyResponse",
      index: true,
    },
    stakeholder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Stakeholder",
      index: true,
    },
    indicatorCode: {
      type: String,
      required: [true, "Indicator code is required"],
      trim: true,
      uppercase: true,
      maxlength: [30, "Indicator code cannot exceed 30 characters"],
      match: [/^[A-Z0-9_-]+$/, "Indicator code must be alphanumeric with optional dashes or underscores"],
      index: true,
    },
    automaticStatus: {
      type: String,
      enum: VERIFICATION_STATUS_VALUES,
      required: true,
    },
    finalStatus: {
      type: String,
      enum: VERIFICATION_STATUS_VALUES,
      required: true,
      index: true,
    },
    isReviewed: {
      type: Boolean,
      default: true,
      index: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    isOverridden: {
      type: Boolean,
      default: false,
      index: true,
    },
    overrideReason: {
      type: String,
      trim: true,
      default: "",
      maxlength: [1000, "Override reason cannot exceed 1000 characters"],
    },
    reviewerNotes: {
      type: String,
      trim: true,
      default: "",
      maxlength: [1000, "Reviewer notes cannot exceed 1000 characters"],
    },
    overriddenBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    overriddenAt: {
      type: Date,
      default: null,
    },
    history: {
      type: [ReviewHistoryEntrySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

IndicatorReviewSchema.index(
  { project: 1, surveyRound: 1, entityType: 1, entityId: 1, indicatorCode: 1 },
  { unique: true }
);

if (mongoose.models && mongoose.models.IndicatorReview) {
  delete mongoose.models.IndicatorReview;
}

const IndicatorReview = mongoose.model("IndicatorReview", IndicatorReviewSchema);

export default IndicatorReview;
