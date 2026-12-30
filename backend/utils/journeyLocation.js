const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');

const MAX_GPS_ACCURACY_METRES = 100;
const LIVE_GPS_MAX_AGE_MS = 30000;
const snapshots = new Map();
const fields = 'current_location last_location_updated_at last_location_accuracy last_location_source last_location_journey_id';
const number = (value) => value == null || value === '' || !['number', 'string'].includes(typeof value) ? null : Number(value);

const parseDriverLocation = (payload, now = Date.now()) => {
  const lat = number(payload?.lat);
  const lng = number(payload?.lng);
  const accuracy = number(payload?.accuracy);
  const timestamp = payload?.timestamp == null ? NaN : new Date(payload.timestamp).getTime();
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || payload?.mocked === true ||
      !Number.isFinite(timestamp) || timestamp <= 0 || timestamp > now + LIVE_GPS_MAX_AGE_MS ||
      payload?.source !== 'driver_gps' || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > MAX_GPS_ACCURACY_METRES) return null;
  return { lat, lng, accuracy, timestamp: new Date(timestamp), source: 'driver_gps' };
};

const locationOf = (record) => {
  const lat = number(record?.current_location?.lat);
  const lng = number(record?.current_location?.lng);
  return parseDriverLocation({ lat, lng, timestamp: record?.last_location_updated_at, accuracy: record?.last_location_accuracy, source: record?.last_location_source });
};

const rememberJourneyLocation = (journeyId, scheduleId, fix) => {
  if (!fix) return null;
  const previous = snapshots.get(String(journeyId));
  const isLive = fix.isLive !== false && !(previous?.isLive === false && new Date(fix.timestamp).getTime() === new Date(previous.timestamp).getTime());
  const payload = { ...fix, isLive, location_is_live: isLive, tripId: String(journeyId), journeyId: String(journeyId), scheduleId: String(scheduleId || journeyId) };
  for (const id of new Set([payload.journeyId, payload.scheduleId])) {
    const previous = snapshots.get(id);
    if (!previous || new Date(fix.timestamp).getTime() >= new Date(previous.timestamp).getTime()) snapshots.set(id, payload);
  }
  return payload;
};

const getCachedJourneyLocation = (id) => snapshots.get(String(id)) || null;
const markJourneyLocationOffline = (id) => {
  const fix = getCachedJourneyLocation(id);
  if (!fix) return null;
  return rememberJourneyLocation(fix.tripId, fix.scheduleId, { ...fix, isLive: false });
};
const clearJourneyLocations = () => snapshots.clear();
const expireJourneyLocations = () => {
  for (const [id, fix] of snapshots) if (Date.now() - new Date(fix.timestamp).getTime() > 120000) snapshots.delete(id);
};
const newerThan = (timestamp) => ({ $or: [{ last_location_updated_at: null }, { last_location_updated_at: { $lt: timestamp } }] });

const persistJourneyLocation = async ({ schedule, instance, fix }) => {
  const model = instance ? JourneyInstance : Schedule;
  const id = instance?._id || schedule._id;
  const cached = getCachedJourneyLocation(id);
  if (cached && new Date(cached.timestamp).getTime() > new Date(fix.timestamp).getTime()) return { accepted: false, fix: cached };
  const update = {
    current_location: { lat: fix.lat, lng: fix.lng }, last_location_updated_at: fix.timestamp,
    last_location_accuracy: fix.accuracy, last_location_source: fix.source,
  };
  const updated = await model.findOneAndUpdate({ _id: id, ...newerThan(fix.timestamp) }, { $set: update }, { returnDocument: 'after' }).select(fields).lean();
  if (!updated) {
    const current = locationOf(await model.findById(id).select(fields).lean());
    rememberJourneyLocation(id, schedule._id, current);
    return { accepted: false, fix: current };
  }
  if (instance) await Schedule.updateOne({ _id: schedule._id, ...newerThan(fix.timestamp) }, { $set: { ...update, last_location_journey_id: instance._id } });
  rememberJourneyLocation(id, schedule._id, fix);
  return { accepted: true, fix };
};

const getPassengerJourneyLocation = (schedule, instance) => {
  const id = instance?._id || schedule?._id;
  let stored = instance ? locationOf(instance) : locationOf(schedule);
  if (!stored && instance) {
    const matches = String(schedule.last_location_journey_id || '') === String(instance._id);
    if (matches) stored = locationOf(schedule);
  }
  const cached = getCachedJourneyLocation(id);
  const fix = cached && (!stored || new Date(cached.timestamp).getTime() >= new Date(stored.timestamp).getTime()) ? cached : stored;
  const timestamp = new Date(fix?.timestamp || 0).getTime();
  return {
    current_location: fix ? { lat: fix.lat, lng: fix.lng } : null,
    last_location_updated_at: fix?.timestamp || null,
    location_accuracy: fix?.accuracy ?? null,
    location_source: fix?.source || null,
    location_is_live: Boolean(fix && fix.isLive !== false && fix.source === 'driver_gps' && Number.isFinite(fix.accuracy) && fix.accuracy <= MAX_GPS_ACCURACY_METRES && timestamp > 0 && Math.abs(Date.now() - timestamp) <= LIVE_GPS_MAX_AGE_MS),
  };
};

module.exports = { parseDriverLocation, persistJourneyLocation, rememberJourneyLocation, getCachedJourneyLocation, markJourneyLocationOffline, clearJourneyLocations, expireJourneyLocations, getPassengerJourneyLocation };
