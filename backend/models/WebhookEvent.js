const mongoose = require("mongoose");

const webhookEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, unique: true, index: true },
    eventType: { type: String, required: true, index: true },
    status: { type: String, enum: ["RECEIVED", "PROCESSED", "FAILED"], default: "RECEIVED", index: true },
    entityId: { type: String, default: null },
    attempts: { type: Number, default: 1 },
    lastError: { type: String, default: null },
    processedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

module.exports = mongoose.model("WebhookEvent", webhookEventSchema);
