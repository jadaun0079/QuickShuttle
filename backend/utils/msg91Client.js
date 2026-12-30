const axios = require("axios");

const MSG91_BASE_URL = "https://control.msg91.com/api/v5";
const MSG91_TIMEOUT_MS = 10000;

const getRequiredMsg91Config = (keys) => {
  const config = {};
  const missing = [];

  for (const key of keys) {
    const value = String(process.env[key] || "").trim();
    if (!value) missing.push(key);
    config[key] = value;
  }

  if (missing.length > 0) {
    const error = new Error(`Missing MSG91 configuration: ${missing.join(", ")}`);
    error.code = "MSG91_CONFIG";
    throw error;
  }

  return config;
};

const toMsg91Mobile = (phone) => {
  const raw = String(phone || "").trim();
  let digits = raw.replace(/\D/g, "");

  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10 && /^[6-9]/.test(digits)) digits = `91${digits}`;

  const isValid = /^[1-9]\d{7,14}$/.test(digits);
  const wasExplicitInternational = raw.startsWith("+") || digits.startsWith("91");
  if (!isValid || (digits.length === 10 && !wasExplicitInternational)) {
    const error = new Error("Phone number must include a valid country code.");
    error.code = "INVALID_PHONE_NUMBER";
    throw error;
  }

  return digits;
};

const readProviderMessage = (payload, fallback) => {
  if (typeof payload === "string" && payload.trim()) return payload.trim();
  return String(
    payload?.message ||
      payload?.error ||
      payload?.description ||
      payload?.data?.message ||
      fallback ||
      "MSG91 request failed.",
  );
};

const isProviderFailure = (payload) => {
  const type = String(payload?.type || "").toLowerCase();
  const status = String(payload?.status || "").toLowerCase();
  return (
    payload?.success === false ||
    type === "error" ||
    type === "failure" ||
    status === "error" ||
    status === "failed" ||
    status === "failure"
  );
};

const classifyProviderError = (payload, httpStatus) => {
  const message = readProviderMessage(payload, "").toLowerCase();
  if (
    httpStatus === 401 ||
    httpStatus === 403 ||
    message.includes("authkey") ||
    message.includes("authentication") ||
    message.includes("unauthorized")
  ) {
    return "MSG91_AUTH";
  }
  if (message.includes("template")) return "MSG91_TEMPLATE";
  if (message.includes("flow")) return "MSG91_FLOW";
  if (message.includes("caller")) return "MSG91_CALLER_ID";
  return String(payload?.code || payload?.errorCode || `MSG91_HTTP_${httpStatus || 200}`);
};

const createMsg91Error = (payload, httpStatus, fallback) => {
  const error = new Error(readProviderMessage(payload, fallback));
  error.code = classifyProviderError(payload, httpStatus);
  error.status = httpStatus || null;
  error.providerPayload = payload;
  return error;
};

const requestMsg91 = async ({
  method,
  url,
  params,
  data,
  allowProviderError = false,
  authInQuery = false,
}) => {
  const { MSG91_AUTH_KEY } = getRequiredMsg91Config(["MSG91_AUTH_KEY"]);

  try {
    const response = await axios({
      method,
      baseURL: MSG91_BASE_URL,
      url,
      params: authInQuery ? { ...params, authkey: MSG91_AUTH_KEY } : params,
      data,
      timeout: MSG91_TIMEOUT_MS,
      headers: {
        accept: "application/json",
        authkey: MSG91_AUTH_KEY,
        "content-type": "application/json",
      },
    });

    if (!allowProviderError && isProviderFailure(response.data)) {
      throw createMsg91Error(response.data, response.status);
    }

    return response.data;
  } catch (error) {
    if (error?.providerPayload || error?.code === "MSG91_CONFIG") throw error;
    if (error?.response) {
      throw createMsg91Error(
        error.response.data,
        error.response.status,
        error.message,
      );
    }
    const providerError = new Error(error?.message || "MSG91 request failed.");
    providerError.code = String(error?.code || "MSG91_NETWORK");
    throw providerError;
  }
};

const extractRequestId = (payload, depth = 0) => {
  if (!payload || typeof payload !== "object" || depth > 5) return null;

  for (const key of ["uuid", "UUID", "request_id", "requestId", "id"]) {
    if (payload[key] != null && String(payload[key]).trim()) {
      return String(payload[key]).trim();
    }
  }

  for (const value of Object.values(payload)) {
    if (value && typeof value === "object") {
      const nestedId = extractRequestId(value, depth + 1);
      if (nestedId) return nestedId;
    }
  }

  return null;
};

module.exports = {
  extractRequestId,
  getRequiredMsg91Config,
  isProviderFailure,
  requestMsg91,
  toMsg91Mobile,
};
