const JourneyInstance = require('../models/JourneyInstance');
const Schedule = require('../models/Schedule');
const { emitJourneyStatus } = require('./notifyJourneyStarted');
const { emitDutyStatusUpdated } = require('./socket');

const OVERDUE_GRACE_MS = 10 * 60 * 60 * 1000;
const ACTIVE_STATUSES = ['IN_TRANSIT', 'HALTED_AT_STOP', 'EMERGENCY'];

const completeOverdueJourneys = async ({ now = new Date(), driverId, busId } = {}) => {
  const cutoff = new Date(now.getTime() - OVERDUE_GRACE_MS);
  const assignments = [driverId && { driverId }, busId && { busId }].filter(Boolean);
  const scope = assignments.length ? { $or: assignments } : {};
  const overdue = await JourneyInstance.find({
    ...scope, status: 'ONGOING', plannedArrivalTime: { $lte: cutoff },
  }).populate('scheduleId').lean();
  let completed = 0;
  for (const instance of overdue) {
    const result = await JourneyInstance.updateOne({
      _id: instance._id, status: 'ONGOING', plannedArrivalTime: { $lte: cutoff },
    }, { $set: { status: 'COMPLETED', dutyStatus: 'COMPLETED', actualArrivalTime: now } });
    if (!result.modifiedCount) continue;
    completed += 1;
    const schedule = instance.scheduleId;
    if (!schedule?._id) continue;
    if (!await JourneyInstance.exists({ scheduleId: schedule._id, status: 'ONGOING' })) {
      await Schedule.updateOne({ _id: schedule._id, status: { $in: ACTIVE_STATUSES } }, {
        $set: { status: 'ACTIVE', actualEndTime: now },
      });
    }
    emitJourneyStatus(schedule, instance, 'COMPLETED');
    emitDutyStatusUpdated({ scheduleId: schedule._id, journeyInstanceId: instance._id,
      journeyStatus: 'COMPLETED', driverId: instance.driverId, dutyStatus: 'COMPLETED', source: 'auto_end_overdue' });
  }
  const legacy = await Schedule.find({ ...scope, status: { $in: ACTIVE_STATUSES }, arrivalDate: { $lte: cutoff } }).lean();
  for (const schedule of legacy) {
    if (await JourneyInstance.exists({ scheduleId: schedule._id })) continue;
    const result = await Schedule.updateOne({
      _id: schedule._id, status: { $in: ACTIVE_STATUSES }, arrivalDate: { $lte: cutoff },
    }, { $set: { status: 'COMPLETED', dutyStatus: 'COMPLETED', actualEndTime: now } });
    if (!result.modifiedCount) continue;
    completed += 1;
    emitJourneyStatus(schedule, null, 'COMPLETED');
    emitDutyStatusUpdated({ scheduleId: schedule._id, journeyStatus: 'COMPLETED',
      driverId: schedule.driverId, dutyStatus: 'COMPLETED', source: 'auto_end_overdue' });
  }
  return completed;
};

module.exports = { completeOverdueJourneys, OVERDUE_GRACE_MS };
