const crypto = require('crypto');
class RidePlanError extends Error {
  constructor(code, message, status = 409, nextAction = null) {
    super(message); this.code = code; this.status = status; this.nextAction = nextAction;
  }
}
const fail = (code, message, status = 409, nextAction = null) => { throw new RidePlanError(code, message, status, nextAction); };
const handle = (fn) => async (req, res) => {
  try { res.json({ success: true, data: await fn(req) }); }
  catch (error) {
    console.error('[RidePlan Error]', error);
    const code = error.code === 11000 ? 'VERSION_CONFLICT' : error.code || 'RIDE_PLAN_UNAVAILABLE';
    res.status(error instanceof RidePlanError ? error.status : ['ValidationError', 'CastError'].includes(error.name) ? 400 : 503)
      .json({ success: false, code, message: error instanceof RidePlanError ? error.message : 'This ride-plan operation could not be completed. Please retry.',
        correlationId: req.id || crypto.randomUUID(), nextAction: error.nextAction || 'RETRY' });
  }
};
module.exports = { RidePlanError, fail, handle };
