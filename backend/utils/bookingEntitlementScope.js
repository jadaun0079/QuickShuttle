const { getIndiaDayLabel } = require('../constants/commutePlans');

const compactId = (value) => value?._id || value || null;

const buildJourneyEntitlementClauses = ({
  scheduleId,
  journeyInstanceId = null,
  entitlementDate = null,
}) => {
  const sid = compactId(scheduleId);
  const instanceId = compactId(journeyInstanceId);
  if (!sid) return [];
  const parsedEntitlementDate = entitlementDate ? new Date(entitlementDate) : null;
  const hasEntitlementDate =
    parsedEntitlementDate && !Number.isNaN(parsedEntitlementDate.getTime());
  const monthlyValidity = hasEntitlementDate
    ? {
        validFrom: { $lte: parsedEntitlementDate },
        validUntil: { $gte: parsedEntitlementDate },
      }
    : {};
  const days = hasEntitlementDate ? [getIndiaDayLabel(parsedEntitlementDate), 'All Days'] : [];
  const outboundDays = hasEntitlementDate ? { runningDaysSnapshot: { $in: days } } : {};
  const returnDays = hasEntitlementDate ? { $or: [
    { returnRunningDaysSnapshot: { $in: days } },
    { 'returnRunningDaysSnapshot.0': { $exists: false }, ...outboundDays },
  ] } : {};

  return [
    {
      scheduleId: sid,
      planType: { $ne: 'MONTHLY' },
      cancelledDirections: { $ne: 'OUTBOUND' },
      ...(instanceId ? { journeyInstanceId: instanceId } : {}),
    },
    {
      returnScheduleId: sid,
      planType: { $ne: 'MONTHLY' },
      cancelledDirections: { $ne: 'RETURN' },
      ...(instanceId ? { returnJourneyInstanceId: instanceId } : {}),
    },
    { planType: 'MONTHLY', scheduleId: sid, cancelledDirections: { $ne: 'OUTBOUND' }, ...monthlyValidity, ...outboundDays },
    { planType: 'MONTHLY', returnScheduleId: sid, cancelledDirections: { $ne: 'RETURN' }, ...monthlyValidity, ...returnDays },
  ];
};

const buildJourneyEntitlementScope = (journey) => ({
  $or: buildJourneyEntitlementClauses(journey),
});

const buildMonthlyScheduleEntitlementClauses = ({
  scheduleId,
  journeyInstanceIds = [],
  validFrom,
  validUntil,
}) => {
  const sid = compactId(scheduleId);
  const from = validFrom ? new Date(validFrom) : null;
  const until = validUntil ? new Date(validUntil) : null;
  if (
    !sid ||
    !from ||
    !until ||
    Number.isNaN(from.getTime()) ||
    Number.isNaN(until.getTime())
  ) {
    return [];
  }

  const instanceIds = journeyInstanceIds.map(compactId).filter(Boolean);
  const clauses = [
    {
      planType: 'MONTHLY',
      scheduleId: sid,
      cancelledDirections: { $ne: 'OUTBOUND' },
      validFrom: { $lte: until },
      validUntil: { $gte: from },
    },
    {
      planType: 'MONTHLY',
      returnScheduleId: sid,
      cancelledDirections: { $ne: 'RETURN' },
      validFrom: { $lte: until },
      validUntil: { $gte: from },
    },
    { planType: { $ne: 'MONTHLY' }, scheduleId: sid, journeyInstanceId: null, cancelledDirections: { $ne: 'OUTBOUND' } },
    { planType: { $ne: 'MONTHLY' }, returnScheduleId: sid, returnJourneyInstanceId: null, cancelledDirections: { $ne: 'RETURN' } },
  ];
  if (instanceIds.length) {
    clauses.push(
      { planType: { $ne: 'MONTHLY' }, scheduleId: sid, journeyInstanceId: { $in: instanceIds }, cancelledDirections: { $ne: 'OUTBOUND' } },
      { planType: { $ne: 'MONTHLY' }, returnScheduleId: sid, returnJourneyInstanceId: { $in: instanceIds }, cancelledDirections: { $ne: 'RETURN' } },
    );
  }
  return clauses;
};

module.exports = {
  buildJourneyEntitlementClauses,
  buildJourneyEntitlementScope,
  buildMonthlyScheduleEntitlementClauses,
};
