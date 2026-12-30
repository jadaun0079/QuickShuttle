const mongoose = require("mongoose");

const shouldUseMongoTransactions = () =>
  process.env.NODE_ENV === "production" &&
  String(process.env.DISABLE_MONGO_TRANSACTIONS || "").toLowerCase() !== "true";

async function runMongoTransaction(work) {
  const v2Enabled = ['SALES', 'REDEMPTION', 'FLEXI'].some((flag) => String(process.env[`RIDE_PLANS_${flag}`]).toLowerCase() === 'true');
  const hasV2Inventory = !v2Enabled && mongoose.connection.readyState === 1 &&
    await require('../models/Booking').exists({ entitlementVersion: 2, bookingStatus: { $in: ['Pending', 'Confirmed', 'Boarded'] } });
  if (v2Enabled || hasV2Inventory) {
    return require('../ridePlans/transaction').strictTransaction(work);
  }
  if (!shouldUseMongoTransactions()) {
    return work(null);
  }

  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => work(session));
  } finally {
    await session.endSession();
  }
}

const withSession = (query, session) => (session ? query.session(session) : query);

const withSessionOptions = (session, options = {}) =>
  session ? { ...options, session } : options;

module.exports = {
  runMongoTransaction,
  shouldUseMongoTransactions,
  withSession,
  withSessionOptions,
};
