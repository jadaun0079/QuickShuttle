const mongoose = require("mongoose");

const NOTIFICATION_TYPES = [
  "TRIP_ASSIGNED",
  "TRIP_REASSIGNED",
  "TRIP_UNASSIGNED",
  "TRIP_CANCELLED",
  "TRIP_UPDATED",
  "TRIP_RESCHEDULED",
  "DUTY_ALERT",
  "TRIP_AUTO_CANCELLED",
  "STOP_DELAYED",
];

const driverNotificationSchema = new mongoose.Schema(
  {
    driverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Driver",
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    scheduleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Schedule",
      default: null,
    },
    dedupeKey: {
      type: String,
      default: null,
      trim: true,
    },
    meta: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    read: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  { timestamps: true },
);

driverNotificationSchema.index({ driverId: 1, createdAt: -1 });
driverNotificationSchema.index({ driverId: 1, read: 1 });
driverNotificationSchema.index(
  { driverId: 1, dedupeKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupeKey: { $type: "string" } },
  },
);

const DriverNotification = mongoose.model("DriverNotification", driverNotificationSchema);
DriverNotification.NOTIFICATION_TYPES = NOTIFICATION_TYPES;
module.exports = DriverNotification;
