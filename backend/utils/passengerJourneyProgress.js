const { RUNNING_TRIP_STATUSES } = require('../constants/passengerJourney');

const getCrossedStopIndexSet = (progress = {}) => {
  const crossed = new Set();
  for (const entry of Array.isArray(progress.crossedStops) ? progress.crossedStops : []) {
    const index = Number(entry?.stop_index);
    if (Number.isInteger(index) && index >= 0) crossed.add(index);
  }
  const current = Number(progress.current_stop_index);
  if (RUNNING_TRIP_STATUSES.includes(String(progress.scheduleStatus || progress.status).toUpperCase()) && Number.isInteger(current)) {
    for (let index = 0; index < current; index += 1) crossed.add(index);
  }
  return crossed;
};

const getPassengerJourneyProgress = (schedule, instance = null) => {
  if (schedule?.isRecurring && instance) {
    const status = String(instance.status || '').toUpperCase();
    if (status !== 'ONGOING') return { crossedStops: [], current_stop_index: 0, scheduleStatus: status || 'SCHEDULED' };
    const masterStatus = String(schedule.status || '').toUpperCase();
    return {
      crossedStops: Array.isArray(schedule.crossedStops) ? schedule.crossedStops : [],
      current_stop_index: Number.isInteger(Number(schedule.current_stop_index)) ? Number(schedule.current_stop_index) : 0,
      scheduleStatus: RUNNING_TRIP_STATUSES.includes(masterStatus) ? masterStatus : 'IN_TRANSIT',
    };
  }
  return {
    crossedStops: Array.isArray(schedule?.crossedStops) ? schedule.crossedStops : [],
    current_stop_index: Number.isInteger(Number(schedule?.current_stop_index)) ? Number(schedule.current_stop_index) : 0,
    scheduleStatus: schedule?.scheduleStatus || schedule?.status || 'ACTIVE',
  };
};

module.exports = { getCrossedStopIndexSet, getPassengerJourneyProgress };
