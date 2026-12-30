const normalizeOrigin = (value) => {
  const raw = String(value || "").trim();
  if (!raw) return "";

  try {
    return new URL(raw).origin.toLowerCase();
  } catch {
    return raw.replace(/\/+$/, "").toLowerCase();
  }
};

const uniqueOrigins = (origins = []) => [...new Set(origins)];

const PRODUCTION_DEFAULT_ORIGINS = [
  "https://quickshuttle.in",
  "https://www.quickshuttle.in",
];

/** Local Expo web / Vite / Metro ports used while debugging against live API. */
const LOCAL_DEV_ORIGINS = [
  "http://localhost:3000",
  "http://localhost:5001",
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:5175",
  "http://localhost:8081",
  "http://localhost:8082",
  "http://localhost:8083",
  "http://localhost:8084",
  "http://localhost:8085",
  "http://localhost:8086",
  "http://localhost:19000",
  "http://localhost:19006",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:5001",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174",
  "http://127.0.0.1:8081",
  "http://127.0.0.1:8085",
  "http://127.0.0.1:19000",
  "http://127.0.0.1:19006",
];

/**
 * Allow localhost browser origins even when NODE_ENV=production so Expo web
 * can hit the live API for debugging. Set CORS_ALLOW_LOCALHOST=false to lock down.
 */
const shouldAllowLocalhost = () => {
  const flag = String(process.env.CORS_ALLOW_LOCALHOST || "")
    .trim()
    .toLowerCase();
  if (flag === "false" || flag === "0" || flag === "no") return false;
  return true;
};

const parseOriginsFromEnv = () => {
  const envOrigins = String(process.env.CORS_ORIGINS || "")
    .split(",")
    .map((origin) => normalizeOrigin(origin))
    .filter(Boolean);

  const origins = [
    ...PRODUCTION_DEFAULT_ORIGINS,
    ...(shouldAllowLocalhost() ? LOCAL_DEV_ORIGINS : []),
    ...envOrigins,
  ];

  return uniqueOrigins(origins.map((origin) => normalizeOrigin(origin)));
};

const resolveAllowedOrigins = () => parseOriginsFromEnv();

const isOriginAllowed = (origin, allowedOrigins) =>
  allowedOrigins.includes(normalizeOrigin(origin));

const makeOriginValidator = (allowedOrigins) => (origin, callback) => {
  // Allow native/mobile requests that may not send Origin header.
  if (!origin) return callback(null, true);

  if (isOriginAllowed(origin, allowedOrigins)) {
    return callback(null, true);
  }

  return callback(new Error("CORS origin denied."));
};

const buildCorsOptions = () => {
  const allowedOrigins = resolveAllowedOrigins();
  return {
    origin: makeOriginValidator(allowedOrigins),
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  };
};

const buildSocketCorsOptions = () => {
  const allowedOrigins = resolveAllowedOrigins();
  return {
    origin: makeOriginValidator(allowedOrigins),
    methods: ["GET", "POST"],
    credentials: true,
  };
};

module.exports = {
  resolveAllowedOrigins,
  buildCorsOptions,
  buildSocketCorsOptions,
};
