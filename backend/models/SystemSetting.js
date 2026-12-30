const mongoose = require("mongoose");
const {
  PUBLIC_BUSINESS_SETTING_DEFAULTS,
} = require("../constants/publicBusinessSettings");
const {
  DUTY_ESCALATION_CHANNEL,
  DUTY_ESCALATION_CHANNELS,
} = require('../constants/dutyEscalation');

const systemSettingSchema = new mongoose.Schema(
  {
    appName: {
      type: String,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.appName,
    },
    supportEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.supportEmail,
    },
    supportPhone: {
      type: String,
      trim: true,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.supportPhone,
    },
    supportWhatsApp: {
      type: String,
      trim: true,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.supportWhatsApp,
    },
    registeredBusinessName: {
      type: String,
      trim: true,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.registeredBusinessName,
    },
    registeredBusinessAddress: {
      type: String,
      trim: true,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.registeredBusinessAddress,
    },
    supportHours: {
      type: String,
      trim: true,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.supportHours,
    },
    grievanceOfficerName: {
      type: String,
      trim: true,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.grievanceOfficerName,
    },
    passengerSoftUpdateEnabled: {
      type: Boolean,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.passengerSoftUpdateEnabled,
    },
    latestPassengerAppVersion: {
      type: String,
      trim: true,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.latestPassengerAppVersion,
    },
    passengerAndroidStoreUrl: {
      type: String,
      trim: true,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.passengerAndroidStoreUrl,
    },
    passengerIosStoreUrl: {
      type: String,
      trim: true,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.passengerIosStoreUrl,
    },
    passengerUpdateTitle: {
      type: String,
      trim: true,
      maxlength: 80,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.passengerUpdateTitle,
    },
    passengerUpdateMessage: {
      type: String,
      trim: true,
      maxlength: 240,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.passengerUpdateMessage,
    },
    driverSoftUpdateEnabled: {
      type: Boolean,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.driverSoftUpdateEnabled,
    },
    latestDriverAppVersion: {
      type: String,
      trim: true,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.latestDriverAppVersion,
    },
    driverAndroidStoreUrl: {
      type: String,
      trim: true,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.driverAndroidStoreUrl,
    },
    driverIosStoreUrl: {
      type: String,
      trim: true,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.driverIosStoreUrl,
    },
    driverUpdateTitle: {
      type: String,
      trim: true,
      maxlength: 80,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.driverUpdateTitle,
    },
    driverUpdateMessage: {
      type: String,
      trim: true,
      maxlength: 240,
      default: PUBLIC_BUSINESS_SETTING_DEFAULTS.driverUpdateMessage,
    },
    taxPercentage: {
      type: Number,
      default: 0,
    },
    convenienceFee: {
      type: Number,
      default: 0,
    },
    isMaintenanceMode: {
      type: Boolean,
      default: false,
    },
    enableSmsNotifications: {
      type: Boolean,
      default: true,
    },
    enableEmailNotifications: {
      type: Boolean,
      default: true,
    },
    enableStaffAdminLogin: {
      type: Boolean,
      default: false,
    },
    notificationRetentionDays: {
      type: Number,
      default: 30,
      min: 1,
      max: 365,
    },
    dutyEscalationChannel: {
      type: String,
      enum: DUTY_ESCALATION_CHANNELS,
      default: DUTY_ESCALATION_CHANNEL.CALL,
    },
    // When true, drivers may end an ongoing journey from anywhere, in addition to
    // the normal final-stop geofence rule.
    allowDriverEndJourneyAnywhere: {
      type: Boolean,
      default: false,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
    },
  },
  { timestamps: true },
);

module.exports = mongoose.model("SystemSetting", systemSettingSchema);
