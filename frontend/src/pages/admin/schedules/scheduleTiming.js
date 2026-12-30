export function findScheduleRoute(routes, routeId) {
  const id = String(routeId?._id || routeId || "");
  return routes.find((route) => String(route._id) === id)
    || routes.find((route) => String(route.reverseRouteId?._id) === id)?.reverseRouteId
    || (typeof routeId === "object" ? routeId : null);
}

export function getRouteDurationMinutes(route) {
  const total = Number(route?.totalTime);
  if (Number.isFinite(total) && Math.round(total) > 0) return Math.round(total);

  const stops = Array.isArray(route?.stops) ? route.stops : [];
  if (stops.length < 2) return null;
  const minutes = stops.map((stop) => Number(stop?.time_from_prev_mins || 0));
  if (minutes.some((value) => !Number.isFinite(value) || value < 0)) return null;
  const sum = minutes.reduce((duration, value) => duration + Math.round(value), 0);
  return sum > 0 ? sum : null;
}

export function fillArrivalFromRoute(form, route, dateField = "departureDate") {
  const duration = getRouteDurationMinutes(route);
  const date = form[dateField];
  const time = form.departureTime;
  if (!duration || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return form;
  }

  // UTC arithmetic preserves the entered wall-clock date/time across midnight.
  const departure = new Date(`${date}T${time}:00.000Z`);
  if (!Number.isFinite(departure.getTime()) || departure.toISOString().slice(0, 10) !== date) {
    return form;
  }
  const arrival = new Date(departure.getTime() + duration * 60000);
  if (!Number.isFinite(arrival.getTime())) return form;
  const arrivalDate = arrival.toISOString().slice(0, 10);
  const arrivalTime = arrival.toISOString().slice(11, 16);
  if (arrivalDate === form.arrivalDate && arrivalTime === form.arrivalTime) return form;
  return { ...form, arrivalDate, arrivalTime };
}

export function updateScheduleTiming(form, field, value, route, dateField = "departureDate") {
  const next = { ...form, [field]: value };
  if (field === dateField && form.arrivalDate === form[dateField]) {
    next.arrivalDate = value;
  }
  return ["routeId", dateField, "departureTime"].includes(field)
    ? fillArrivalFromRoute(next, route, dateField)
    : next;
}
