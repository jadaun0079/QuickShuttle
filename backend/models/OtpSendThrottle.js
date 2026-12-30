const mongoose = require("mongoose");

const otpSendThrottleSchema = new mongoose.Schema(
  {
    phone: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    sendTimestamps: {
      type: [Date],
      default: [],
    },
    revision: {
      type: Number,
      default: 0,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expireAfterSeconds: 0 },
    },
  },
  { timestamps: true },
);

module.exports = mongoose.model("OtpSendThrottle", otpSendThrottleSchema);
