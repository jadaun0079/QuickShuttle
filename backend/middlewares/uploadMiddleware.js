const fs = require("fs");
const path = require("path");
const multer = require("multer");

const DRIVER_PROFILE_UPLOAD_DIR = path.join(
  __dirname,
  "..",
  "uploads",
  "driver-profiles",
);

const PASSENGER_PROFILE_UPLOAD_DIR = path.join(
  __dirname,
  "..",
  "uploads",
  "passenger-profiles",
);

fs.mkdirSync(DRIVER_PROFILE_UPLOAD_DIR, { recursive: true });
fs.mkdirSync(PASSENGER_PROFILE_UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, DRIVER_PROFILE_UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const driverId = String(req.user?._id || "driver");
    const originalExt = path.extname(file.originalname || "").toLowerCase();
    const ext = [".jpg", ".jpeg", ".png", ".webp"].includes(originalExt)
      ? originalExt
      : ".jpg";
    cb(null, `${driverId}-${Date.now()}${ext}`);
  },
});

const fileFilter = (_req, file, cb) => {
  if (!file?.mimetype?.startsWith("image/")) {
    cb(new Error("Only image uploads are allowed."), false);
    return;
  }
  cb(null, true);
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
});

const uploadDriverProfilePhotoMiddleware = (req, res, next) => {
  upload.fields([
    { name: "profilePhoto", maxCount: 1 },
    { name: "photo", maxCount: 1 },
    { name: "file", maxCount: 1 },
  ])(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || "Profile photo upload failed.",
      });
    }

    const preferredFile =
      req.files?.profilePhoto?.[0] || req.files?.photo?.[0] || req.files?.file?.[0] || null;

    if (preferredFile) {
      req.file = preferredFile;
    }

    return next();
  });
};

// ─── Passenger profile photo upload ───
const passengerStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, PASSENGER_PROFILE_UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const passengerId = String(req.user?._id || "passenger");
    const originalExt = path.extname(file.originalname || "").toLowerCase();
    const ext = [".jpg", ".jpeg", ".png", ".webp"].includes(originalExt)
      ? originalExt
      : ".jpg";
    cb(null, `${passengerId}-${Date.now()}${ext}`);
  },
});

const passengerUpload = multer({
  storage: passengerStorage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 },
});

const uploadPassengerProfilePhotoMiddleware = (req, res, next) => {
  passengerUpload.fields([
    { name: "profilePhoto", maxCount: 1 },
    { name: "photo", maxCount: 1 },
    { name: "file", maxCount: 1 },
  ])(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || "Profile photo upload failed.",
      });
    }

    const preferredFile =
      req.files?.profilePhoto?.[0] || req.files?.photo?.[0] || req.files?.file?.[0] || null;

    if (preferredFile) {
      req.file = preferredFile;
    }

    return next();
  });
};

module.exports = {
  uploadDriverProfilePhotoMiddleware,
  uploadPassengerProfilePhotoMiddleware,
};
