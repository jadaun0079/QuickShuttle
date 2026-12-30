const idOf = (value) => String(value?._id || value || "");
const dateKey = (value) => {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date) : "";
};

export const getScheduleLegs = (schedule) => [
  { label: "Outbound", schedule },
  { label: "Return", schedule: schedule?.pairedScheduleId && typeof schedule.pairedScheduleId === "object"
    ? schedule.pairedScheduleId : schedule?.returnSchedule },
].filter((leg) => leg.schedule && typeof leg.schedule === "object" && leg.schedule._id);

export const findScheduleLeg = (schedules, scheduleId) => {
  for (const parent of schedules) {
    const legs = getScheduleLegs(parent);
    const selected = legs.find((leg) => idOf(leg.schedule) === String(scheduleId));
    if (selected) return { parent, legs, schedule: selected.schedule };
  }
  return { parent: null, legs: [], schedule: null };
};

export const selectDatedInstance = (instances, selectedId, preferredDateKey = "") => {
  const exact = instances.find((instance) => idOf(instance) === String(selectedId));
  if (exact) return exact;
  if (preferredDateKey) {
    const dated = instances.find((instance) =>
      (instance.recurrenceDateKey || instance.serviceDateKey || dateKey(instance.plannedDepartureTime)) === preferredDateKey);
    return dated || null;
  }
  const today = dateKey(new Date());
  return instances.find((instance) => dateKey(instance.plannedDepartureTime) >= today) || instances[0] || null;
};

export const pairedInstanceDateKey = (fromSchedule, toSchedule, instance) => {
  const origin = dateKey(fromSchedule?.departureDate);
  const target = dateKey(toSchedule?.departureDate);
  const occurrence = instance?.recurrenceDateKey || instance?.serviceDateKey || dateKey(instance?.plannedDepartureTime);
  const result = Date.parse(occurrence) + Date.parse(target) - Date.parse(origin);
  return Number.isFinite(result) ? new Date(result).toISOString().slice(0, 10) : "";
};
