const crypto = require('node:crypto');
const { RidePlanError } = require('../ridePlans/errors');
const settlements = require('./planSettlements');
const handle = work => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { res.json({ success: true, data: await work(req) }); }
  catch (error) {
    const known = error instanceof RidePlanError, correlationId = req.id || crypto.randomUUID();
    if (!known) console.error('[Plan settlement]', { correlationId, code: error.code || error.name });
    res.status(known ? error.status : 503).json({ success: false, code: known ? error.code : 'PLAN_SETTLEMENT_UNAVAILABLE',
      message: known ? error.message : 'The plan payment could not be saved. Retry with the same details or check its history.', correlationId });
  }
};
module.exports = {
  preview: handle(req => settlements.preview(req.user, req.params.id, req.body.entitlementId)),
  record: handle(req => settlements.recordPayment(req.user, req.params.id, req.body)),
  history: handle(req => settlements.history(req.user, req.params.id, req.query.page)),
};
