import mongoose from "mongoose";

export const CODING_CLASSIFICATION_VALUES = [
  "clear_change",
  "mixed",
  "no_change",
  "not_applicable",
];

export const AnswerCodingSchema = new mongoose.Schema(
  {
    questionCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    classification: {
      type: String,
      enum: [...CODING_CLASSIFICATION_VALUES, null],
      default: null,
    },
    starred: {
      type: Boolean,
      default: false,
    },
    notes: {
      type: String,
      trim: true,
      default: "",
      maxlength: [1000, "Coding notes cannot exceed 1000 characters"],
    },
    codedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    codedByName: {
      type: String,
      trim: true,
      default: "",
    },
    codedAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);
