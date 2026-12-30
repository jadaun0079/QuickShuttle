const JourneyInstance = require('../models/JourneyInstance');
const Schedule = require('../models/Schedule');
const { getJourneyDutyWindow } = require('./dutyAlertWindow');

const acceptJourneyDuty = async (journeyId, driverId, now = new Date()) => {
  let instance = await JourneyInstance.findOne({ _id: journeyId, driverId }).lean();
  let schedule;
  if (!instance) {
    schedule = await Schedule.findOne({ _id: journeyId, driverId }).lean();
    instance = await JourneyInstance.findOne({
      scheduleId: journeyId,
      driverId,
      plannedDepartureTime: {
        $gte: new Date(now.getTime() - 8 * 60 * 60_000),
        $lte: new Date(now.getTime() + 48 * 60 * 60_000),
      },
      status: { $in: ['SCHEDULED', 'ONGOING', 'IN_TRANSIT', 'HALTED_AT_STOP'] },
    }).sort({ plannedDepartureTime: 1 }).lean();
  }
  const record = instance || (schedule?.isRecurring !== true ? schedule : null);
  if (!record) return { status: 404, message: 'Journey not found for this driver.' };
  const scheduleId = instance?.scheduleId || record._id;
  const result = (accepted) => ({
    status: 200,
    data: {
      journeyId: String(accepted._id),
      journeyInstanceId: instance ? String(instance._id) : null,
      scheduleId: String(scheduleId),
      journeyStatus: accepted.status,
      driverId: String(driverId),
      dutyStatus: 'ACCEPTED',
      attemptCount: accepted.attemptCount,
      lastAlertSentAt: accepted.lastAlertSentAt,
    },
  });
  if (['CANCELLED', 'COMPLETED'].includes(record.status)) {
    return { status: 409, message: 'This journey is no longer available for duty acceptance.' };
  }
  const syncOneOffMaster = async (accepted) => {
    if (instance) {
      await Schedule.updateOne({
        _id: scheduleId,
        isRecurring: { $ne: true },
        status: { $nin: ['CANCELLED', 'COMPLETED'] },
      }, { $set: { dutyStatus: 'ACCEPTED' }, $max: { attemptCount: accepted.attemptCount || 1 } });
    }
    return result(accepted);
  };
  if (record.dutyStatus === 'ACCEPTED') return syncOneOffMaster(record);
  const window = getJourneyDutyWindow(record, now);
  if (!window.active) {
    return {
      status: 409,
      code: 'DUTY_ALERT_EXPIRED',
      message: 'Accept duty during the 15-minute window starting 30 minutes before departure.',
      data: { dutyAlertWindow: window },
    };
  }
  const Model = instance ? JourneyInstance : Schedule;
  const departureField = instance ? 'plannedDepartureTime' : 'departureDate';
  const accepted = await Model.findOneAndUpdate({
    _id: record._id,
    driverId,
    status: record.status,
    [departureField]: record[departureField],
    dutyStatus: { $in: ['PENDING', 'ALERT_1', 'ALERT_2', 'ALERT_3', 'ESCALATED', 'ACCEPTED'] },
  }, {
    $set: { dutyStatus: 'ACCEPTED' },
    $max: { attemptCount: 1 },
  }, { returnDocument: 'after' }).lean();
  if (!accepted) return { status: 409, message: 'Journey changed. Refresh and try again.' };
  return syncOneOffMaster(accepted);
};

module.exports = { acceptJourneyDuty };
