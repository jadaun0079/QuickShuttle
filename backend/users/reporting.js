const { Purchase } = require('../ridePlans/models');
const WalletTransaction = require('../models/WalletTransaction');
const PlanSettlement = require('./planSettlementModel');
const S = require('../wallet/settlementConstants');

const PAID = ['FULFILLED', 'PARTIALLY_REFUNDED', 'REFUND_PENDING', 'REFUNDED'];
const currentMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);

function monthRange(month) {
  if (month === 'all') return {};
  if (typeof month !== 'string' || !/^(?:20|21)\d{2}-(?:0[1-9]|1[0-2])$/.test(month)) return null;
  const start = new Date(`${month}-01T00:00:00+05:30`);
  const [year, number] = month.split('-').map(Number);
  return { $gte: start, $lt: new Date(Date.UTC(year, number, 1) - 330 * 60000) };
}

async function loadPlanPurchaseSummaries(ownerIds) {
  if (!ownerIds.length) return new Map();
  const rows = await Purchase.aggregate([
    { $match: { ownerId: { $in: ownerIds }, kind: 'PRODUCT_PURCHASE', state: { $in: PAID } } },
    { $group: { _id: '$ownerId', count: { $sum: 1 },
      highestAmountPaise: { $max: { $ifNull: ['$capturedPaise', '$amountPaise'] } },
      latestPurchasedAt: { $max: { $ifNull: ['$paidAt', '$createdAt'] } } } },
  ]);
  return new Map(rows.map(({ _id, ...summary }) => [String(_id), summary]));
}

async function loadSettlementReport(month) {
  const range = monthRange(month);
  if (!range) return null;
  const dates = month === 'all' ? {} : { createdAt: range };
  const [wallet, plans] = await Promise.all([
    WalletTransaction.aggregate([
      { $match: { ...dates, reason: S.REASON, type: S.TYPE, status: S.STATUS } },
      { $group: { _id: '$userId', amountPaise: { $sum: { $round: [{ $multiply: ['$amount', 100] }, 0] } }, count: { $sum: 1 } } },
    ]),
    PlanSettlement.aggregate([
      { $match: dates },
      { $group: { _id: '$ownerId', amountPaise: { $sum: '$amountPaise' }, count: { $sum: 1 } } },
    ]),
  ]);
  const byPassenger = new Map();
  for (const [source, rows] of [['wallet', wallet], ['plan', plans]]) {
    for (const { _id, amountPaise, count } of rows) {
      const id = String(_id);
      if (!byPassenger.has(id)) byPassenger.set(id, { userId: id });
      byPassenger.get(id)[source] = { amountPaise, count };
    }
  }
  return { month, passengers: [...byPassenger.values()] };
}

async function settlementReport(req, res) {
  try {
    const data = await loadSettlementReport(req.query.month || currentMonth());
    if (!data) return res.status(400).json({ success: false, message: 'Choose a valid month (YYYY-MM) or all time.' });
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, data });
  } catch (error) {
    console.error('[Passenger settlement report]', error);
    return res.status(503).json({ success: false, message: 'Payment totals could not be loaded. Please retry.' });
  }
}

module.exports = { monthRange, loadPlanPurchaseSummaries, loadSettlementReport, settlementReport };
