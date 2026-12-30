/**
 * Wraps async Express route handlers so rejected promises and thrown errors
 * reach the centralized error middleware via `next(err)`.
 */
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

module.exports = { asyncHandler };
