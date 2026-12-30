const trim = (value) => String(value || "").trim();

export const detectMobilePlatform = (userAgent = "") => {
  const ua = String(userAgent).toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return "ios";
  if (/android/.test(ua)) return "android";
  return "other";
};

export const getAndroidStoreUrl = () =>
  trim(import.meta.env.VITE_PASSENGER_APP_ANDROID_URL) ||
  "https://play.google.com/store/apps/details?id=com.quickshuttle.passenger";

export const getIosStoreUrl = () => trim(import.meta.env.VITE_PASSENGER_APP_IOS_URL);

export const getStoreUrlForPlatform = (platform) => {
  if (platform === "android") return getAndroidStoreUrl() || null;
  if (platform === "ios") return getIosStoreUrl() || null;
  return null;
};

export const getSmartDownloadPageUrl = () =>
  trim(import.meta.env.VITE_PASSENGER_APP_DOWNLOAD_URL) || "/download";
