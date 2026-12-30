const cache = new Map();
const flights = new Map();
let generation = 0;

const removeOldestEntry = () => {
  const oldestKey = cache.keys().next().value;
  if (oldestKey !== undefined) cache.delete(oldestKey);
};

const cacheJsonResponse = ({ ttlMs, maxEntries = 100, sharedCache = true }) => {
  return async (req, res, next) => {
    const key = req.originalUrl;
    const requestGeneration = generation;
    if (!sharedCache) res.set("Cache-Control", "no-store");
    const now = Date.now();
    const cached = cache.get(key);
    if (cached && cached.expiresAt > now) {
      res.set("X-QuickShuttle-Cache", "HIT");
      return res.status(cached.statusCode).json(cached.body);
    }
    if (cached) cache.delete(key);

    const currentFlight = flights.get(key);
    if (currentFlight) {
      try {
        const result = await currentFlight.promise;
        res.set("X-QuickShuttle-Cache", "COALESCED");
        return res.status(result.statusCode).json(result.body);
      } catch {
        return next();
      }
    }

    let resolveFlight;
    let rejectFlight;
    const promise = new Promise((resolve, reject) => {
      resolveFlight = resolve;
      rejectFlight = reject;
    });
    promise.catch(() => {});
    const flight = { promise };
    flights.set(key, flight);

    const originalJson = res.json.bind(res);
    let settled = false;
    const settleFailure = () => {
      if (settled) return;
      settled = true;
      if (flights.get(key) === flight) flights.delete(key);
      rejectFlight(new Error("Response was not cacheable."));
    };

    res.json = (body) => {
      const statusCode = res.statusCode || 200;
      if (statusCode >= 200 && statusCode < 300) {
        const result = {
          body,
          statusCode,
          expiresAt: Date.now() + ttlMs,
        };
        if (requestGeneration === generation) {
          if (cache.size >= maxEntries) removeOldestEntry();
          cache.set(key, result);
        }
        settled = true;
        if (flights.get(key) === flight) flights.delete(key);
        resolveFlight(result);
        res.set("Cache-Control", sharedCache && requestGeneration === generation
          ? `public, max-age=0, s-maxage=${Math.ceil(ttlMs / 1000)}` : "no-store");
        res.set("X-QuickShuttle-Cache", "MISS");
      } else {
        settleFailure();
      }
      return originalJson(body);
    };

    res.once("close", settleFailure);
    return next();
  };
};

const clearJsonResponseCache = () => {
  generation += 1;
  cache.clear();
  flights.clear();
};

module.exports = { cacheJsonResponse, clearJsonResponseCache };
