const mongoose = require("mongoose");
const {
  CHAT_REPORT_REASONS,
  CHAT_REPORT_STATUS,
} = require("../constants/chatSafety");

const chatReportSchema = new mongoose.Schema(
  {
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
      index: true,
    },
    messageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      required: true,
      index: true,
    },
    reporterId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    reporterType: {
      type: String,
      enum: ["passenger", "driver"],
      required: true,
    },
    reportedId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    reportedType: {
      type: String,
      enum: ["passenger", "driver"],
      required: true,
    },
    reason: {
      type: String,
      enum: Object.values(CHAT_REPORT_REASONS),
      default: CHAT_REPORT_REASONS.OTHER,
    },
    details: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    status: {
      type: String,
      enum: Object.values(CHAT_REPORT_STATUS),
      default: CHAT_REPORT_STATUS.OPEN,
      index: true,
    },
  },
  { timestamps: true },
);

chatReportSchema.index(
  { messageId: 1, reporterId: 1, reporterType: 1 },
  { unique: true },
);

module.exports = mongoose.model("ChatReport", chatReportSchema);
