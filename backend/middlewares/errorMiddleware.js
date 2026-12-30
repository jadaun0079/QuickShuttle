/**
 * Operational errors controllers/middleware can throw to control HTTP status.
 */
class AppError extends Error {
  constructor(message, statusCode = 500) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

const errorHandler = (err, req, res, _next) => {
  const statusCode = err.statusCode || err.status || 500;
  const isProduction = process.env.NODE_ENV === "production";
  const isDev = process.env.NODE_ENV === "development";
  const isServerError = statusCode >= 500;
  const safeMessage = isProduction && isServerError
    ? "Internal server error."
    : err.message || "Request failed.";

  if (isServerError) {
    console.error("Server error:", err.stack || err.message);
  } else {
    console.warn(`HTTP ${statusCode}:`, err.message);
  }

  res.status(statusCode).json({
    success: false,
    message: safeMessage,
    ...(isDev && statusCode >= 500 ? { error: err.message } : {}),
  });
};

module.exports = { AppError, errorHandler };
