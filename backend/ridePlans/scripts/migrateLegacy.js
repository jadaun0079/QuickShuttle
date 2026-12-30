const crypto = require('crypto');
const mongoose = require('mongoose');
const protectedFields = ['_id', 'customerId', 'scheduleId', 'journeyInstanceId', 'returnScheduleId', 'returnJourneyInstanceId',
  'validFrom', 'validUntil', 'runningDaysSnapshot', 'returnRunningDaysSnapshot', 'commuteDirection', 'pnrNumber', 'qrCodeHash',
  'seatNumbers', 'boardingLogs', 'totalAmount', 'amountPaid', 'fareSnapshot', 'earningDriverId', 'earningRecognizedAt',
  'phonePeMerchantTransactionId', 'phonePeTransactionId', 'refundAmount', 'refundStatus', 'createdAt'];
const checksum = (record) => crypto.createHash('sha256').update(JSON.stringify(Object.fromEntries(protectedFields.map((key) => [key, record[key]])))).digest('hex');
const migrate = async ({ apply = false, afterId = null, limit = 500 } = {}) => {
  const collection = mongoose.connection.collection('bookings');
  const rows = await collection.find({ planType: 'MONTHLY', entitlementVersion: { $ne: 2 }, ...(afterId ? { _id: { $gt: new mongoose.Types.ObjectId(afterId) } } : {}) })
    .sort({ _id: 1 }).limit(Math.min(5000, limit)).toArray();
  const now = new Date(), report = { dryRun: !apply, examined: rows.length, active: 0, expired: 0, pending: 0, paidPaise: 0,
    missingValidity: 0, missingDriver: 0, missingFare: 0, paymentRefundExceptions: 0, plannedWrites: 0, applied: 0, identityChecksums: [], overlaps: [],
    overlapScope: 'CURRENT_BATCH_ONLY', nextCheckpoint: rows.at(-1)?._id || null };
  const owners = new Map();
  for (const record of rows) {
    if (record.paymentStatus === 'Pending') report.pending += 1;
    else if (record.validUntil && record.validUntil >= now) report.active += 1;
    else report.expired += 1;
    if (['Completed', 'Refunded'].includes(record.paymentStatus)) report.paidPaise += Math.round(Number(record.amountPaid || record.totalAmount || 0) * 100);
    if (['Confirmed', 'Boarded'].includes(record.bookingStatus) && !['Completed', 'Refunded'].includes(record.paymentStatus) ||
      record.refundStatus === 'FAILED' || Number(record.refundAmount || 0) > Number(record.amountPaid || record.totalAmount || 0)) report.paymentRefundExceptions += 1;
    if (!record.validFrom || !record.validUntil) report.missingValidity += 1;
    if (!record.earningDriverId) report.missingDriver += 1;
    if (!record.fareSnapshot?.planAmount) report.missingFare += 1;
    report.identityChecksums.push({ id: record._id, hash: checksum(record) });
    for (const seat of record.seatNumbers || []) for (const scheduleId of [record.scheduleId, record.returnScheduleId].filter(Boolean)) {
      if (seat.status === 'Cancelled') continue;
      const key = `${scheduleId}:${seat.seatNumber}`;
      const prior = owners.get(key) || [];
      for (const other of prior) if (record.validFrom <= other.validUntil && record.validUntil >= other.validFrom) report.overlaps.push({ bookingId: record._id, otherBookingId: other._id });
      prior.push(record); owners.set(key, prior);
    }
    if (record.entitlementVersion === 1 && record.legacyPolicyDesignation === 'LEGACY_MONTHLY_PURCHASED_CONTRACT') continue;
    report.plannedWrites += 1;
    if (apply) {
      await collection.updateOne({ _id: record._id, entitlementVersion: { $ne: 2 } }, { $set: {
        entitlementVersion: 1, legacyPolicyDesignation: 'LEGACY_MONTHLY_PURCHASED_CONTRACT', ridePlanMetadataMigration: 1 } });
      const after = await collection.findOne({ _id: record._id });
      if (checksum(after) !== checksum(record)) throw new Error('Legacy identity changed; stop migration and investigate.');
      report.applied += 1;
    }
  }
  return report;
};
if (require.main === module) {
  const args = process.argv.slice(2), read = (flag) => args[args.indexOf(flag) + 1];
  const uri = args.includes('--uri') ? read('--uri') : null;
  if (!uri) { process.stderr.write('Provide an explicit --uri. Default mode is read-only; no .env is loaded.\n'); process.exitCode = 1; }
  else mongoose.connect(uri).then(async () => {
    const result = await migrate({ apply: args.includes('--apply-metadata'), afterId: args.includes('--after') ? read('--after') : null });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  }).catch((error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }).finally(() => mongoose.disconnect());
}
module.exports = { migrate, checksum, protectedFields };
