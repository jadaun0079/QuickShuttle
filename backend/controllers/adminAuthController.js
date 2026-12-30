const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Admin = require("../models/Admin");
const { sendOTP: sendEmail } = require("../utils/emailService");
const {
  sendOTP: sendSMS,
  verifyOTP: verifySMSOTP,
  normalizeIndianMobile,
} = require("../utils/smsService");
const {
  clearPasswordResetGrant,
  hasValidPasswordResetGrant,
  issuePasswordResetGrant,
} = require("../utils/passwordResetGrant");
const { OTP_PURPOSE } = require("../constants/otpConstants");
const {
  executeRateLimitedOtpSend,
  isOtpSendThrottleError,
  respondWithOtpThrottleError,
} = require("../utils/otpSendThrottle");

// ─── Helper: Generate JWT with type tag ───
const generateToken = (id, sessionVersion = 0) => {
  const payload = { id, type: "admin", sv: Number(sessionVersion) || 0 };
  const token = jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE || "7d",
  });
  const { iat, exp } = jwt.decode(token);
  return exp - iat < 86400 ? jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: "1d" }) : token;
};

// Email-only OTP generation. Phone codes are owned by MSG91 OTP.
const generateEmailOTPCode = () =>
  Math.floor(100000 + Math.random() * 900000).toString();

const isBootstrapSecretValid = (providedSecret) => {
  const expectedSecret = String(process.env.ADMIN_BOOTSTRAP_SECRET || "").trim();
  if (!expectedSecret) return false;
  return String(providedSecret || "").trim() === expectedSecret;
};

// ═══════════════════════════════════════════════
//  POST /api/auth/register-admin
// ═══════════════════════════════════════════════
const registerAdmin = async (req, res) => {
  try {
    const { name, email, password, phone } = req.body;
    const bootstrapSecret =
      req.headers["x-bootstrap-secret"] || req.body?.bootstrapSecret;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Name, email, and password are required.",
      });
    }

    const superAdminExists = await Admin.exists({ adminRole: "superadmin" });
    const inProduction = process.env.NODE_ENV === "production";

    if ((superAdminExists || inProduction) && !isBootstrapSecretValid(bootstrapSecret)) {
      return res.status(403).json({
        success: false,
        message: "Admin registration is restricted. Valid bootstrap secret required.",
      });
    }

    const existingAdmin = await Admin.findOne({
      email: email.trim().toLowerCase(),
    });
    if (existingAdmin) {
      return res.status(400).json({
        success: false,
        message: "Admin with this email already exists.",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const admin = await Admin.create({
      name,
      email: email.trim().toLowerCase(),
      password: hashedPassword,
      phone: phone || "",
      adminRole: "superadmin",
    });

    const token = generateToken(admin._id, admin.sessionVersion);

    res.status(201).json({
      success: true,
      message: "Admin registered successfully.",
      data: {
        user: {
          _id: admin._id,
          name: admin.name,
          email: admin.email,
          phone: admin.phone,
          adminRole: admin.adminRole,
        },
        token,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Admin registration failed.",
      error: error.message,
    });
  }
};

// ═══════════════════════════════════════════════
//  POST /api/auth/admin-login  (Email + Password)
// ═══════════════════════════════════════════════
const adminLogin = async (req, res) => {
  try {
    const { phone, password } = req.body;

    if (!phone || !password) {
      return res.status(400).json({
        success: false,
        message: "Phone and password are required.",
      });
    }

    const admin = await Admin.findOne({ phone: phone.trim() }).select("+password +sessionVersion");
    if (!admin) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials: Phone not registered.",
      });
    }

    if (!admin.isActive) {
      return res
        .status(403)
        .json({ success: false, message: "Account has been deactivated." });
    }

    // Check global staff login setting if user is just a staff member
    if (admin.adminRole === "staff" || admin.adminRole === "support") {
      const SystemSetting = require("../models/SystemSetting");
      const settings = await SystemSetting.findOne();
      if (settings && settings.enableStaffAdminLogin === false) {
        return res.status(403).json({
          success: false,
          message:
            "Staff logins are currently disabled globally by Superadmin.",
        });
      }
    }

    const isMatch = await bcrypt.compare(password, admin.password);
    if (!isMatch) {
      return res
        .status(401)
        .json({ success: false, message: "Invalid credentials." });
    }

    const token = generateToken(admin._id, admin.sessionVersion);

    res.status(200).json({
      success: true,
      message: "Admin login successful.",
      data: {
        user: {
          _id: admin._id,
          name: admin.name,
          email: admin.email,
          phone: admin.phone,
          adminRole: admin.adminRole,
          department: admin.department,
          notificationsLastReadAt: admin.notificationsLastReadAt || null,
        },
        token,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Admin login failed.",
      error: error.message,
    });
  }
};

// ═══════════════════════════════════════════════
//  POST /api/auth/forgot-password  (Email OTP)
// ═══════════════════════════════════════════════
const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res
        .status(400)
        .json({ success: false, message: "Email is required." });
    }

    const admin = await Admin.findOne({ email: email.trim().toLowerCase() }).select("+resetOTP +resetOTPExpires");
    if (!admin) {
      return res
        .status(404)
        .json({ success: false, message: "Admin with this email not found." });
    }

    const otp = generateEmailOTPCode();
    admin.resetOTP = otp;
    admin.resetOTPExpires = Date.now() + 10 * 60 * 1000; // 10 minutes
    await admin.save();

    try {
      await sendEmail(email, otp);
      res.status(200).json({
        success: true,
        message: "Password reset OTP sent to your email.",
      });
    } catch (mailError) {
      admin.resetOTP = undefined;
      admin.resetOTPExpires = undefined;
      await admin.save();
      return res.status(500).json({
        success: false,
        message: "Error sending reset email. Please try again later.",
        error: mailError.message,
      });
    }
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Forgot password request failed.",
      error: error.message,
    });
  }
};

// ─── POST /api/auth/verify-reset-otp ───
const verifyResetOTP = async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) {
      return res
        .status(400)
        .json({ success: false, message: "Email and OTP are required." });
    }

    const admin = await Admin.findOne({
      email: email.trim().toLowerCase(),
      resetOTP: String(otp).trim(),
      resetOTPExpires: { $gt: Date.now() },
    }).select("+resetOTP +resetOTPExpires");

    if (!admin) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid or expired OTP." });
    }

    res.status(200).json({
      success: true,
      message: "OTP verified successfully. You can now reset your password.",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "OTP verification failed.",
      error: error.message,
    });
  }
};

// ─── POST /api/auth/reset-password ───
const resetPassword = async (req, res) => {
  try {
    const { email, otp, password } = req.body;
    if (!email || !otp || !password) {
      return res.status(400).json({
        success: false,
        message: "Email, OTP, and password are required.",
      });
    }

    const admin = await Admin.findOne({
      email: email.trim().toLowerCase(),
      resetOTP: String(otp).trim(),
      resetOTPExpires: { $gt: Date.now() },
    }).select("+password +sessionVersion +resetOTP +resetOTPExpires");

    if (!admin) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid or expired OTP." });
    }

    admin.password = await bcrypt.hash(password, 10);
    admin.resetOTP = undefined;
    admin.resetOTPExpires = undefined;
    admin.sessionVersion = (Number(admin.sessionVersion) || 0) + 1;
    await admin.save();

    res.status(200).json({
      success: true,
      message: "Password reset successful. You can now login.",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Password reset failed.",
      error: error.message,
    });
  }
};

// ═══════════════════════════════════════════════
//  POST /api/auth/admin/forgot-password/send-otp (Phone SMS OTP)
// ═══════════════════════════════════════════════
const adminForgotPasswordSendOtp = async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone) {
      return res
        .status(400)
        .json({ success: false, message: "Phone number is required." });
    }

    const normalizedPhone = normalizeIndianMobile(phone);
    if (!normalizedPhone) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid phone number." });
    }

    const admin = await Admin.findOne({ phone: normalizedPhone }).select(
      "+passwordResetGrantDigest +passwordResetGrantExpires",
    );
    if (!admin) {
      return res
        .status(404)
        .json({ success: false, message: "Admin account not found." });
    }

    if (!admin.isActive) {
      return res
        .status(403)
        .json({ success: false, message: "Account has been deactivated." });
    }

    clearPasswordResetGrant(admin);
    await admin.save();

    const otpLimit = await executeRateLimitedOtpSend({
      phone: normalizedPhone,
      send: () => sendSMS(normalizedPhone, OTP_PURPOSE.PASSWORD_RESET),
    });

    return res
      .status(200)
      .json({
        success: true,
        message: "OTP sent successfully.",
        data: otpLimit,
      });
  } catch (error) {
    if (isOtpSendThrottleError(error)) {
      return respondWithOtpThrottleError(res, error);
    }
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to send forgot-password OTP. Please try again.",
      });
  }
};

// ═══════════════════════════════════════════════
//  POST /api/auth/admin/forgot-password/verify-otp
// ═══════════════════════════════════════════════
const adminForgotPasswordVerifyOtp = async (req, res) => {
  try {
    const { phone, otp } = req.body;
    if (!phone || !otp) {
      return res
        .status(400)
        .json({ success: false, message: "Phone and OTP are required." });
    }

    const normalizedPhone = normalizeIndianMobile(phone);
    if (!normalizedPhone) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid phone number." });
    }

    const admin = await Admin.findOne({ phone: normalizedPhone }).select(
      "+passwordResetGrantDigest +passwordResetGrantExpires",
    );

    if (!admin) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid or expired OTP." });
    }

    const isApproved = await verifySMSOTP(normalizedPhone, otp);
    if (!isApproved) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid or expired OTP." });
    }

    issuePasswordResetGrant(admin, { phone: normalizedPhone, code: otp });
    await admin.save();

    return res
      .status(200)
      .json({ success: true, message: "OTP verified successfully." });
  } catch (error) {
    return res
      .status(500)
      .json({
        success: false,
        message: "OTP verification failed. Please try again.",
      });
  }
};

// ═══════════════════════════════════════════════
//  POST /api/auth/admin/forgot-password/reset
// ═══════════════════════════════════════════════
const adminForgotPasswordReset = async (req, res) => {
  try {
    const { phone, otp, newPassword } = req.body;
    if (!phone || !otp || !newPassword) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Phone, OTP, and newPassword are required.",
        });
    }

    if (String(newPassword).length < 6) {
      return res
        .status(400)
        .json({
          success: false,
          message: "New password must be at least 6 characters.",
        });
    }

    const normalizedPhone = normalizeIndianMobile(phone);
    if (!normalizedPhone) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid phone number." });
    }

    const admin = await Admin.findOne({ phone: normalizedPhone }).select(
      "+password +sessionVersion +passwordResetGrantDigest +passwordResetGrantExpires",
    );

    if (!admin) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid or expired OTP." });
    }

    if (!admin.isActive) {
      return res
        .status(403)
        .json({ success: false, message: "Account has been deactivated." });
    }

    const hasResetApproval = hasValidPasswordResetGrant(admin, {
      phone: normalizedPhone,
      code: otp,
    }) || await verifySMSOTP(normalizedPhone, otp);
    if (!hasResetApproval) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid or expired OTP." });
    }

    admin.password = await bcrypt.hash(newPassword, 10);
    clearPasswordResetGrant(admin);
    admin.sessionVersion = (Number(admin.sessionVersion) || 0) + 1;
    await admin.save();

    return res.status(200).json({
      success: true,
      message:
        "Password reset successful. Please login with your new password.",
    });
  } catch (error) {
    return res
      .status(500)
      .json({
        success: false,
        message: "Password reset failed. Please try again.",
      });
  }
};

module.exports = {
  registerAdmin,
  adminLogin,
  forgotPassword,
  verifyResetOTP,
  resetPassword,
  adminForgotPasswordSendOtp,
  adminForgotPasswordVerifyOtp,
  adminForgotPasswordReset,
};
