const dutyFlowState = new Map();

const CLOSED_STATE_TTL_MS = 6 * 60 * 60 * 1000; // 6h
const OPEN_STATE_TTL_MS = 12 * 60 * 60 * 1000; // 12h

const toId = (scheduleId) => String(scheduleId || "").trim();

const ensureState = (scheduleId) => {
  const id = toId(scheduleId);
  if (!id) return null;

  if (!dutyFlowState.has(id)) {
    dutyFlowState.set(id, {
      firstAlertSentAt: null,
      secondAlertSentAt: null,
      acceptedAt: null,
      ownerCallPlacedAt: null,
      ownerCallReason: null,
      updatedAt: Date.now(),
    });
  }

  return dutyFlowState.get(id);
};

const touchState = (scheduleId) => {
  const state = ensureState(scheduleId);
  if (!state) return null;
  state.updatedAt = Date.now();
  return state;
};

const getDutyState = (scheduleId) => {
  const id = toId(scheduleId);
  if (!id) return null;
  return dutyFlowState.get(id) || null;
};

const isDutyAccepted = (scheduleId) => {
  const state = getDutyState(scheduleId);
  return Boolean(state?.acceptedAt);
};

const hasOwnerCallPlaced = (scheduleId) => {
  const state = getDutyState(scheduleId);
  return Boolean(state?.ownerCallPlacedAt);
};

const isFlowClosed = (scheduleId) => {
  const state = getDutyState(scheduleId);
  if (!state) return false;
  return Boolean(state.acceptedAt || state.ownerCallPlacedAt);
};

const markFirstAlertSent = (scheduleId, when = new Date()) => {
  const state = touchState(scheduleId);
  if (!state) return;
  state.firstAlertSentAt = when;
};

const markSecondAlertSent = (scheduleId, when = new Date()) => {
  const state = touchState(scheduleId);
  if (!state) return;
  state.secondAlertSentAt = when;
};

const markDutyAccepted = (scheduleId, when = new Date()) => {
  const state = touchState(scheduleId);
  if (!state) return;
  state.acceptedAt = when;
};

const markOwnerCallPlaced = (scheduleId, reason, when = new Date()) => {
  const state = touchState(scheduleId);
  if (!state) return;
  state.ownerCallPlacedAt = when;
  state.ownerCallReason = reason || null;
};

const clearDutyState = (scheduleId) => {
  const id = toId(scheduleId);
  if (!id) return;
  dutyFlowState.delete(id);
};

const getPendingDutyScheduleIds = () => {
  const ids = [];
  for (const [scheduleId, state] of dutyFlowState.entries()) {
    if (!state.acceptedAt && !state.ownerCallPlacedAt) {
      ids.push(scheduleId);
    }
  }
  return ids;
};

const cleanupDutyState = (now = Date.now()) => {
  for (const [scheduleId, state] of dutyFlowState.entries()) {
    const ageMs = now - (state.updatedAt || 0);
    const isClosed = Boolean(state.acceptedAt || state.ownerCallPlacedAt);
    if (isClosed && ageMs > CLOSED_STATE_TTL_MS) {
      dutyFlowState.delete(scheduleId);
      continue;
    }
    if (!isClosed && ageMs > OPEN_STATE_TTL_MS) {
      dutyFlowState.delete(scheduleId);
    }
  }
};

module.exports = {
  getDutyState,
  isDutyAccepted,
  hasOwnerCallPlaced,
  isFlowClosed,
  markFirstAlertSent,
  markSecondAlertSent,
  markDutyAccepted,
  markOwnerCallPlaced,
  clearDutyState,
  getPendingDutyScheduleIds,
  cleanupDutyState,
};
