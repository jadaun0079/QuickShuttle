const xss = require("xss");

const isPlainObject = (value) =>
  Object.prototype.toString.call(value) === "[object Object]";

const sanitizeValue = (value) => {
  if (typeof value === "string") {
    return xss(value);
  }

  if (Array.isArray(value)) {
    return value.map(sanitizeValue);
  }

  if (isPlainObject(value)) {
    const sanitized = {};
    for (const key of Object.keys(value)) {
      sanitized[key] = sanitizeValue(value[key]);
    }
    return sanitized;
  }

  return value;
};

const sanitizeObjectInPlace = (obj) => {
  if (!obj || typeof obj !== "object") return;
  for (const key of Object.keys(obj)) {
    obj[key] = sanitizeValue(obj[key]);
  }
};

const xssSanitizer = (req, _res, next) => {
  // Campaign HTML and sender secrets use route-specific validation.
  if (/^\/api\/admin\/campaigns(?:\/|\?|$)/.test(req.originalUrl || '')) return next();
  // Do not mutate payment callback payloads before provider authorization validation.
  if (req.originalUrl?.startsWith("/api/payments/webhook")) {
    return next();
  }

  if (req.body) req.body = sanitizeValue(req.body);
  sanitizeObjectInPlace(req.query);
  sanitizeObjectInPlace(req.params);
  return next();
};

module.exports = { xssSanitizer };
