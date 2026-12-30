const PUBLIC_BUSINESS_SETTING_DEFAULTS = Object.freeze({
  appName: "QuickShuttle",
  supportEmail: "support@quickshuttle.in",
  supportPhone: "+91-8076215169",
  supportWhatsApp: "+91-8076215169",
  registeredBusinessName: "UNIVERSAL NCR TRANSPORT",
  businessConstitution: "Proprietorship",
  registeredBusinessAddress:
    "B-266, ALPHA-1, Greater Noida, Gautambuddha Nagar, Uttar Pradesh - 201308, India",
  supportHours: "Monday to Sunday, 24 hours",
  grievanceOfficerName: "Shobhit Thakur",
  websiteUrl: "https://quickshuttle.in",
  passengerSoftUpdateEnabled:
    String(process.env.PASSENGER_SOFT_UPDATE_ENABLED || "true").toLowerCase() !==
    "false",
  latestPassengerAppVersion:
    String(process.env.PASSENGER_LATEST_APP_VERSION || "1.0.4").trim(),
  passengerAndroidStoreUrl:
    String(
      process.env.PASSENGER_ANDROID_STORE_URL ||
        "https://play.google.com/store/apps/details?id=com.quickshuttle.passenger",
    ).trim(),
  passengerIosStoreUrl:
    String(
      process.env.PASSENGER_IOS_STORE_URL ||
        "https://apps.apple.com/in/app/quickshuttle/id6800335430",
    ).trim(),
  passengerUpdateTitle: "Update available",
  passengerUpdateMessage:
    "A newer version of QuickShuttle is ready. Update now for the latest features and fixes.",
  driverSoftUpdateEnabled:
    String(process.env.DRIVER_SOFT_UPDATE_ENABLED || "true").toLowerCase() !==
    "false",
  latestDriverAppVersion: String(
    process.env.DRIVER_LATEST_APP_VERSION || "1.0.1",
  ).trim(),
  driverAndroidStoreUrl:
    String(
      process.env.DRIVER_ANDROID_STORE_URL ||
        "https://play.google.com/store/apps/details?id=com.quickshuttle.driver",
    ).trim(),
  driverIosStoreUrl: String(process.env.DRIVER_IOS_STORE_URL || "").trim(),
  driverUpdateTitle: "Update available",
  driverUpdateMessage:
    "A newer version of the QuickShuttle Driver app is ready. Please update for the latest duty and scanning improvements.",
});

const cleanText = (value, fallback) => {
  const cleaned = String(value || "").trim();
  return cleaned || fallback;
};

const cleanBoolean = (value, fallback) => {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    if (value.trim().toLowerCase() === "true") return true;
    if (value.trim().toLowerCase() === "false") return false;
  }
  return fallback;
};

const toPublicBusinessSettings = (settings = {}) => ({
  appName: cleanText(settings.appName, PUBLIC_BUSINESS_SETTING_DEFAULTS.appName),
  supportEmail: cleanText(
    settings.supportEmail,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.supportEmail,
  ).toLowerCase(),
  supportPhone: cleanText(
    settings.supportPhone,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.supportPhone,
  ),
  supportWhatsApp: cleanText(
    settings.supportWhatsApp,
    settings.supportPhone || PUBLIC_BUSINESS_SETTING_DEFAULTS.supportWhatsApp,
  ),
  registeredBusinessName: cleanText(
    settings.registeredBusinessName,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.registeredBusinessName,
  ),
  businessConstitution: PUBLIC_BUSINESS_SETTING_DEFAULTS.businessConstitution,
  registeredBusinessAddress: cleanText(
    settings.registeredBusinessAddress,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.registeredBusinessAddress,
  ),
  supportHours: cleanText(
    settings.supportHours,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.supportHours,
  ),
  grievanceOfficerName: cleanText(
    settings.grievanceOfficerName,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.grievanceOfficerName,
  ),
  websiteUrl: PUBLIC_BUSINESS_SETTING_DEFAULTS.websiteUrl,
  passengerSoftUpdateEnabled: cleanBoolean(
    settings.passengerSoftUpdateEnabled,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.passengerSoftUpdateEnabled,
  ),
  latestPassengerAppVersion: cleanText(
    settings.latestPassengerAppVersion,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.latestPassengerAppVersion,
  ),
  passengerAndroidStoreUrl: cleanText(
    settings.passengerAndroidStoreUrl,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.passengerAndroidStoreUrl,
  ),
  passengerIosStoreUrl: cleanText(
    settings.passengerIosStoreUrl,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.passengerIosStoreUrl,
  ),
  passengerUpdateTitle: cleanText(
    settings.passengerUpdateTitle,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.passengerUpdateTitle,
  ),
  passengerUpdateMessage: cleanText(
    settings.passengerUpdateMessage,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.passengerUpdateMessage,
  ),
  driverSoftUpdateEnabled: cleanBoolean(
    settings.driverSoftUpdateEnabled,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.driverSoftUpdateEnabled,
  ),
  latestDriverAppVersion: cleanText(
    settings.latestDriverAppVersion,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.latestDriverAppVersion,
  ),
  driverAndroidStoreUrl: cleanText(
    settings.driverAndroidStoreUrl,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.driverAndroidStoreUrl,
  ),
  driverIosStoreUrl: cleanText(
    settings.driverIosStoreUrl,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.driverIosStoreUrl,
  ),
  driverUpdateTitle: cleanText(
    settings.driverUpdateTitle,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.driverUpdateTitle,
  ),
  driverUpdateMessage: cleanText(
    settings.driverUpdateMessage,
    PUBLIC_BUSINESS_SETTING_DEFAULTS.driverUpdateMessage,
  ),
});

module.exports = {
  PUBLIC_BUSINESS_SETTING_DEFAULTS,
  toPublicBusinessSettings,
};
