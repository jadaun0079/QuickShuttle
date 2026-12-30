const mongoose = require("mongoose");

const adminSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      trim: true,
      lowercase: true,
    },
    password: {
      type: String,
      required: [true, "Password is required"],
      minlength: 6,
      select: false,
    },
    phone: {
      type: String,
      required: [true, "Phone number is required"],
      unique: true,
      trim: true,
    },
    // adminRole distinguishes superadmin vs staff vs support
    adminRole: {
      type: String,
      enum: ["superadmin", "staff", "support"],
      default: "staff",
    },
    ridePlanPermissions: { type: [String], default: [] },
    notificationsLastReadAt: {
      type: Date,
      default: null,
    },
    readNotificationIds: {
      type: [String],
      default: [],
    },
    department: {
      type: String,
      trim: true,
      default: "",
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    sessionVersion: {
      type: Number,
      default: 0,
      select: false,
    },
    // Deprecated for phone flows; retained only for the separate email reset flow.
    resetOTP: {
      type: String,
      select: false,
    },
    resetOTPExpires: {
      type: Date,
      select: false,
    },
    // Short-lived proof that MSG91 approved a phone password-reset code.
    // No SMS OTP or MSG91 verification payload is stored locally.
    passwordResetGrantDigest: {
      type: String,
      select: false,
    },
    passwordResetGrantExpires: {
      type: Date,
      select: false,
    },
  },
  { timestamps: true },
);

module.exports = mongoose.model("Admin", adminSchema);
