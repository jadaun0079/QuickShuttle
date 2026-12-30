const Booking = require('../models/Booking');
const JourneyInstance = require('../models/JourneyInstance');
const Schedule = require('../models/Schedule');
const { getServiceDateKey } = require('./serviceDate');

const startOfLocalDay = (value) => {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
};

const getLocalServiceDateKey = (value) => {
  return getServiceDateKey(value);
};

const getInstanceStatePriority = (instance) => {
  const status = String(instance?.status || '').toUpperCase();
  const duty = String(instance?.dutyStatus || '').toUpperCase();
  if (status === 'ONGOING') return 60;
  if (status === 'COMPLETED') return 50;
  if (status === 'CANCELLED') return 40;
  if (duty === 'ACCEPTED') return 30;
  if (['ALERT_1', 'ALERT_2', 'ALERT_3', 'ESCALATED'].includes(duty)) return 20;
  return 10;
};

const chooseCanonicalInstance = (instances, bookingCountByInstance = new Map()) =>
  [...instances].sort((left, right) => {
    const priorityDiff = getInstanceStatePriority(right) - getInstanceStatePriority(left);
    if (priorityDiff) return priorityDiff;
    const bookingDiff =
      (bookingCountByInstance.get(String(right._id)) || 0) -
      (bookingCountByInstance.get(String(left._id)) || 0);
    if (bookingDiff) return bookingDiff;
    return new Date(left.createdAt || 0).getTime() - new Date(right.createdAt || 0).getTime();
  })[0];

const findHistoricalInstanceForLegacyBooking = (booking, instances, now = new Date()) => {
  const bookingDateKey = getLocalServiceDateKey(booking?.createdAt);
  if (!bookingDateKey) return null;
  const matches = instances.filter((instance) => {
    const status = String(instance?.status || '').toUpperCase();
    const departure = new Date(instance?.plannedDepartureTime || instance?.date);
    return (
      String(instance?.scheduleId) === String(booking?.scheduleId) &&
      ['COMPLETED', 'CANCELLED'].includes(status) &&
      Number.isFinite(departure.getTime()) &&
      departure <= now &&
      getLocalServiceDateKey(departure) === bookingDateKey
    );
  });
  return matches.length === 1 ? matches[0] : null;
};

const repairRecurringJourneyState = async (now = new Date()) => {
  const recurringScheduleIds = await Schedule.find({ isRecurring: true }).distinct('_id');
  if (!recurringScheduleIds.length) {
    return { duplicateGroupsMerged: 0, duplicateInstancesRemoved: 0, futureDutyStatesReset: 0 };
  }

  const instances = await JourneyInstance.find({
    scheduleId: { $in: recurringScheduleIds },
  }).select(
    '_id scheduleId date plannedDepartureTime status dutyStatus attemptCount lastAlertSentAt createdAt updatedAt',
  );

  const instanceIds = instances.map((instance) => instance._id);
  const bookingCounts = instanceIds.length
    ? await Booking.aggregate([
        { $match: { journeyInstanceId: { $in: instanceIds } } },
        { $group: { _id: '$journeyInstanceId', count: { $sum: 1 } } },
      ])
    : [];
  const bookingCountByInstance = new Map(
    bookingCounts.map((row) => [String(row._id), Number(row.count) || 0]),
  );

  const groups = new Map();
  instances.forEach((instance) => {
    const dateKey = getLocalServiceDateKey(
      instance.plannedDepartureTime || instance.date,
    );
    if (!dateKey) return;
    const key = `${String(instance.scheduleId)}::${dateKey}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(instance);
  });

  let duplicateGroupsMerged = 0;
  let duplicateInstancesRemoved = 0;
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const canonical = chooseCanonicalInstance(group, bookingCountByInstance);
    const duplicateIds = group
      .filter((instance) => String(instance._id) !== String(canonical._id))
      .map((instance) => instance._id);
    if (!duplicateIds.length) continue;

    await Booking.updateMany(
      { journeyInstanceId: { $in: duplicateIds } },
      { $set: { journeyInstanceId: canonical._id } },
    );
    await Booking.updateMany(
      { returnJourneyInstanceId: { $in: duplicateIds } },
      { $set: { returnJourneyInstanceId: canonical._id } },
    );
    const deleteResult = await JourneyInstance.deleteMany({ _id: { $in: duplicateIds } });
    duplicateGroupsMerged += 1;
    duplicateInstancesRemoved += Number(deleteResult.deletedCount) || 0;
  }

  const canonicalInstances = await JourneyInstance.find({
    scheduleId: { $in: recurringScheduleIds },
  }).select('_id plannedDepartureTime date');
  if (canonicalInstances.length) {
    await JourneyInstance.bulkWrite(
      canonicalInstances.map((instance) => ({
        updateOne: {
          filter: { _id: instance._id },
          update: {
            $set: {
              serviceDateKey: getServiceDateKey(
                instance.plannedDepartureTime || instance.date,
              ),
            },
          },
        },
      })),
      { ordered: false },
    );
  }
  await JourneyInstance.collection.createIndex(
    { scheduleId: 1, serviceDateKey: 1 },
    {
      name: 'schedule_service_date_unique',
      unique: true,
      partialFilterExpression: { serviceDateKey: { $type: 'string' } },
    },
  );

  const [legacyBookings, terminalInstances] = await Promise.all([
    Booking.find({
      scheduleId: { $in: recurringScheduleIds },
      journeyInstanceId: null,
    }).select('_id scheduleId createdAt'),
    JourneyInstance.find({
      scheduleId: { $in: recurringScheduleIds },
      status: { $in: ['COMPLETED', 'CANCELLED'] },
      plannedDepartureTime: { $lte: now },
    }).select('_id scheduleId date plannedDepartureTime status'),
  ]);
  const legacyBackfillWrites = legacyBookings
    .map((booking) => ({
      booking,
      instance: findHistoricalInstanceForLegacyBooking(
        booking,
        terminalInstances,
        now,
      ),
    }))
    .filter(({ instance }) => Boolean(instance))
    .map(({ booking, instance }) => ({
      updateOne: {
        filter: { _id: booking._id, journeyInstanceId: null },
        update: { $set: { journeyInstanceId: instance._id } },
      },
    }));
  const legacyBackfillResult = legacyBackfillWrites.length
    ? await Booking.bulkWrite(legacyBackfillWrites, { ordered: false })
    : null;

  const alertWindowStart = new Date(now.getTime() + 30 * 60_000);
  const resetResult = await JourneyInstance.updateMany(
    {
      scheduleId: { $in: recurringScheduleIds },
      status: 'SCHEDULED',
      dutyStatus: 'ACCEPTED',
      plannedDepartureTime: { $gt: alertWindowStart },
    },
    {
      $set: {
        dutyStatus: 'PENDING',
        attemptCount: 0,
        lastAlertSentAt: null,
        escalationCallPlacedAt: null,
        escalationCallAttemptCount: 0,
        escalationCallSid: null,
        escalationCallStatus: null,
        escalationCallErrorCode: null,
        escalationCallErrorMessage: null,
        escalationCallNextRetryAt: null,
        escalationCallInFlightAt: null,
        escalationChannel: null,
      },
    },
  );

  await Schedule.updateMany(
    { _id: { $in: recurringScheduleIds }, dutyStatus: 'ACCEPTED' },
    { $set: { dutyStatus: 'PENDING', attemptCount: 0, lastAlertSentAt: null } },
  );

  return {
    duplicateGroupsMerged,
    duplicateInstancesRemoved,
    futureDutyStatesReset: Number(resetResult.modifiedCount) || 0,
    historicalBookingsBackfilled:
      Number(legacyBackfillResult?.modifiedCount) || 0,
  };
};

module.exports = {
  chooseCanonicalInstance,
  findHistoricalInstanceForLegacyBooking,
  getInstanceStatePriority,
  getLocalServiceDateKey,
  repairRecurringJourneyState,
  startOfLocalDay,
};
