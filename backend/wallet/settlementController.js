const crypto = require('node:crypto');
const { RidePlanError } = require('../ridePlans/errors');
const settlements = require('./settlements');

const handle = work => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { res.json({ success: true, data: await work(req) }); }
  catch (error) {
    const known = error instanceof RidePlanError;
    const correlationId = req.id || crypto.randomUUID();
    if (!known) console.error('[Wallet settlement]', { correlationId, code: error.code || error.name });
    res.status(known ? error.status : 503).json({ success: false, code: known ? error.code : 'SETTLEMENT_UNAVAILABLE',
      message: known ? error.message : 'The payment record could not be saved. Retry with the same details or check the history.', correlationId });
  }
};
module.exports = {
  history: handle(req => settlements.history(req.user, req.params.id, req.query.page)),
  record: handle(req => settlements.recordPayment(req.user, req.params.id, req.body)),
};
