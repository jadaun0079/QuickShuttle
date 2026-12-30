const express = require("express");
const http = require("http");
const cors = require("cors");
const helmet = require("helmet");
const mongoSanitize = require("express-mongo-sanitize");
const dotenv = require("dotenv");
const path = require("path");
const mongoose = require("mongoose");

dotenv.config({ path: path.join(__dirname, ".env"), override: true });

const connectDB = require("./config/db");
const {
  closeSocketService,
  configureSocketAdapter,
  initSocket,
} = require("./utils/socketService");
const { closePasswordComparePool } = require("./utils/passwordComparePool");
const { errorHandler } = require("./middlewares/errorMiddleware");
const { createRequestCapacityGuard } = require("./middlewares/requestCapacity");
const { xssSanitizer } = require("./middlewares/xssSanitizer");
const { initCronJobs } = require("./utils/cronJobs");
const { buildCorsOptions, resolveAllowedOrigins } = require("./utils/corsConfig");
const { initPaymentOperations } = require("./utils/paymentOperations");
const { validatePhonePeConfiguration } = require("./utils/phonePeClient");
const { repairRecurringJourneyState } = require("./utils/recurringJourneyMaintenance");

const authRoutes = require("./routes/authRoutes");
const seatLayoutTemplateRoutes = require("./routes/seatLayoutTemplateRoutes");
const adminRoutes = require("./routes/adminRoutes");
const driverRoutes = require("./routes/driverRoutes");
const customerRoutes = require("./routes/customerRoutes");
const settingRoutes = require("./routes/settingRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const offerRoutes = require("./routes/offerRoutes");
const contactRoutes = require("./routes/contactRoutes");
const supportRoutes = require("./routes/supportRoutes");
const searchRoutes = require("./routes/searchRoutes");
const chatRoutes = require("./routes/chatRoutes");

const app = express();
const server = http.createServer(app);
let isReady = false;
let isShuttingDown = false;

const parsePositiveInt = (value, fallback, max) => {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
};

const shouldRunBackgroundJobs = () => {
  const configured = String(process.env.RUN_BACKGROUND_JOBS || "").toLowerCase();
  if (configured === "true") return true;
  if (configured === "false") return false;
  const instance = process.env.NODE_APP_INSTANCE;
  return instance == null || String(instance) === "0";
};

// Trust one proxy hop (nginx). Required so express-rate-limit can read
// X-Forwarded-For without throwing ERR_ERL_UNEXPECTED_X_FORWARDED_FOR.
app.set("trust proxy", 1);

initSocket(server);

app.use('/api/campaigns', helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }),
  createRequestCapacityGuard({ maxInFlight: 40 }), require('./campaigns/publicRoutes'));
app.use(cors(buildCorsOptions()));
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use((req, _res, next) => {
  // express-mongo-sanitize v2 reassigns req.query internally, which breaks on Express 5.
  if (req.body && typeof req.body === "object") {
    mongoSanitize.sanitize(req.body);
  }
  if (req.params && typeof req.params === "object") {
    mongoSanitize.sanitize(req.params);
  }
  if (req.query && typeof req.query === "object") {
    mongoSanitize.sanitize(req.query);
  }
  next();
});
app.use(xssSanitizer);
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

app.get("/health/live", (_req, res) => {
  res.status(200).json({ success: true, status: "live" });
});

app.get("/health/ready", (_req, res) => {
  const databaseReady = mongoose.connection.readyState === 1;
  const ready = isReady && databaseReady && !isShuttingDown;
  res.status(ready ? 200 : 503).json({
    success: ready,
    status: ready ? "ready" : "not_ready",
    database: databaseReady ? "connected" : "disconnected",
  });
});

app.use(createRequestCapacityGuard());

app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "QuickShuttle API is running",
    version: "1.0.0",
  });
});

app.use("/api/auth", authRoutes);
// Seat layout templates: mounted explicitly so /api/admin/seat-layout-templates is always registered
app.use("/api/admin", seatLayoutTemplateRoutes);
app.use('/api/admin/campaigns', require('./campaigns/routes'));
app.use("/api/admin", adminRoutes);
app.use("/api/driver", driverRoutes);
app.use("/api/app", customerRoutes);
app.use('/api/app', require('./ridePlans/routes/passenger'));
app.use('/api/admin', require('./ridePlans/routes/admin'));
app.use("/api/settings", settingRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/offers", offerRoutes);
app.use("/api/contact", contactRoutes);
app.use("/api/support", supportRoutes);
app.use("/api/feedback", require("./feedback/routes"));
app.use("/api/search", searchRoutes);
app.use("/api/chat", chatRoutes);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.originalUrl} not found.`,
  });
});

app.use(errorHandler);

const PORT = process.env.PORT || 5000;

server.keepAliveTimeout = parsePositiveInt(
  process.env.HTTP_KEEP_ALIVE_TIMEOUT_MS,
  65_000,
  120_000,
);
server.headersTimeout = parsePositiveInt(
  process.env.HTTP_HEADERS_TIMEOUT_MS,
  70_000,
  125_000,
);
server.requestTimeout = parsePositiveInt(
  process.env.HTTP_REQUEST_TIMEOUT_MS,
  120_000,
  300_000,
);

const startServer = async () => {
  await connectDB();
  await configureSocketAdapter();
  const phonePeConfiguration = validatePhonePeConfiguration();
  if (phonePeConfiguration.enabled === false) {
    console.warn('[PAYMENTS] Disabled by PAYMENTS_ENABLED=false.');
  } else if (!phonePeConfiguration.configured) {
    console.warn(
      `[PAYMENTS] ${phonePeConfiguration.warning} ` +
      'Server will run, but PhonePe payment and refund operations are unavailable.',
    );
  }
  if (shouldRunBackgroundJobs()) {
    const recurringRepair = await repairRecurringJourneyState(new Date());
    if (
      recurringRepair.duplicateInstancesRemoved > 0 ||
      recurringRepair.futureDutyStatesReset > 0 ||
      recurringRepair.historicalBookingsBackfilled > 0
    ) {
      console.log(
        `[JOURNEYS] Repaired ${recurringRepair.duplicateInstancesRemoved} duplicate instance(s) ` +
        `reset ${recurringRepair.futureDutyStatesReset} inherited future duty state(s), ` +
        `and backfilled ${recurringRepair.historicalBookingsBackfilled} historical booking(s).`,
      );
    }
    initCronJobs();
    await require('./campaigns/worker').start();
    require('./feedback/notifications').startFeedbackNotifications();
    await initPaymentOperations();
    const runRidePlanJobs = () => require('./ridePlans/jobs').runJobs().catch((error) =>
      console.error('[RIDE_PLANS] Background work needs retry:', error.code || error.name));
    if (await require('./utils/ridePlanBridge').hasV2Inventory()) {
      await runRidePlanJobs();
      const interval = setInterval(runRidePlanJobs, 60000);
      interval.unref();
    }
  }
  server.listen(PORT, "0.0.0.0", () => {
    isReady = true;
    console.log(`QuickShuttle server listening on 0.0.0.0:${PORT} (LAN + localhost)`);
    console.log(`Environment: ${process.env.NODE_ENV || "development"}`);
  });
};

const shutdown = async (signal) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  isReady = false;
  console.log(`[SERVER] ${signal} received. Draining connections.`);

  const forceExit = setTimeout(() => process.exit(1), 30_000);
  forceExit.unref();
  const serverClosed = server.listening
    ? new Promise((resolve) => server.close(resolve))
    : Promise.resolve();

  await Promise.allSettled([serverClosed, closeSocketService(), require('./campaigns/worker').stop()]);
  await Promise.allSettled([
    closePasswordComparePool(),
    mongoose.disconnect(),
  ]);
  clearTimeout(forceExit);
  process.exit(0);
};

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

startServer().catch((error) => {
  console.error(`Server startup failed: ${error.message}`);
  process.exit(1);
});
