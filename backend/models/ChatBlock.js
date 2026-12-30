const mongoose = require("mongoose");

const chatBlockSchema = new mongoose.Schema(
  {
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
      index: true,
    },
    blockerId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    blockerType: {
      type: String,
      enum: ["passenger", "driver"],
      required: true,
    },
    blockedId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    blockedType: {
      type: String,
      enum: ["passenger", "driver"],
      required: true,
    },
  },
  { timestamps: true },
);

chatBlockSchema.index(
  { blockerId: 1, blockerType: 1, blockedId: 1, blockedType: 1 },
  { unique: true },
);

module.exports = mongoose.model("ChatBlock", chatBlockSchema);
