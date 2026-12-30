const parsePositiveInt = (value, fallback, max) => {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
};

const createRequestCapacityGuard = ({ maxInFlight } = {}) => {
  const limit = parsePositiveInt(
    maxInFlight ?? process.env.MAX_IN_FLIGHT_REQUESTS,
    250,
    5000,
  );
  let inFlight = 0;

  return (req, res, next) => {
    if (inFlight >= limit) {
      res.set("Retry-After", "1");
      return res.status(503).json({
        success: false,
        code: "SERVER_BUSY",
        message: "The service is busy. Please retry shortly.",
        retryAfterSeconds: 1,
      });
    }

    inFlight += 1;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      inFlight = Math.max(0, inFlight - 1);
    };
    res.once("finish", release);
    res.once("close", release);
    return next();
  };
};

module.exports = { createRequestCapacityGuard };
