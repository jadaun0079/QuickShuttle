const ENABLED_SCHEDULE_FILTER = { isEnabled: { $ne: false } };
const isScheduleEnabled = (schedule) => Boolean(schedule) && schedule.isEnabled !== false;

module.exports = { ENABLED_SCHEDULE_FILTER, isScheduleEnabled };
