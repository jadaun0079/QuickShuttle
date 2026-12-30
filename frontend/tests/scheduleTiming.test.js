import test from "node:test";
import assert from "node:assert/strict";
import {
  fillArrivalFromRoute,
  findScheduleRoute,
  getRouteDurationMinutes,
  updateScheduleTiming,
} from "../src/pages/admin/schedules/scheduleTiming.js";

const route = {
  _id: "route-1",
  totalTime: 60,
  stops: [0, 20, 40].map((minutes) => ({ time_from_prev_mins: minutes })),
};
const form = {
  routeId: route._id,
  busId: "bus-1",
  driverId: "driver-1",
  departureDate: "2026-10-02",
  departureTime: "10:00",
  arrivalDate: "2026-10-02",
  arrivalTime: "19:57",
};

test("route duration uses the saved minute total, without double-counting legs", () => {
  assert.equal(getRouteDurationMinutes(route), 60);
  assert.equal(getRouteDurationMinutes({ totalTime: "117" }), 117);
});

test("routes without a saved total fall back to the sum of per-leg minutes", () => {
  assert.equal(getRouteDurationMinutes({ stops: route.stops }), 60);
  assert.equal(getRouteDurationMinutes({ ...route, totalTime: 0 }), 60);
  assert.equal(getRouteDurationMinutes({
    stops: [0, "10.6", "20.4"].map((minutes) => ({ time_from_prev_mins: minutes })),
  }), 31);
});

test("missing or invalid route timings do not invent a trip duration", () => {
  for (const invalid of [null, {}, { totalTime: 0 }, { totalTime: -1 }, {
    stops: [{ time_from_prev_mins: 0 }, { time_from_prev_mins: "invalid" }],
  }, {
    stops: [{ time_from_prev_mins: 0 }, { time_from_prev_mins: -20 }],
  }]) {
    assert.equal(getRouteDurationMinutes(invalid), null);
    assert.equal(fillArrivalFromRoute(form, invalid), form);
  }
});

test("editing a normal or recurring schedule fills arrival from the selected route", () => {
  for (const isRecurring of [false, true]) {
    const original = { ...form, isRecurring };
    assert.deepEqual(fillArrivalFromRoute(original, route), {
      ...original,
      arrivalTime: "11:00",
    });
    assert.equal(original.arrivalTime, "19:57");
  }
});

test("selecting a route calculates arrival even when departure was entered first", () => {
  const draft = { ...form, routeId: "", arrivalTime: "" };
  const updated = updateScheduleTiming(draft, "routeId", route._id, route);
  assert.equal(updated.routeId, route._id);
  assert.equal(updated.arrivalTime, "11:00");
  assert.equal(draft.routeId, "");
});

test("departure changes recalculate arrival immediately", () => {
  const updated = updateScheduleTiming(form, "departureTime", "11:30", route);
  assert.equal(updated.arrivalTime, "12:30");
  assert.equal(updated.departureTime, "11:30");
  assert.equal(updated.busId, form.busId);
  assert.equal(updated.driverId, form.driverId);
});

test("changing routes uses the new duration rather than the old schedule window", () => {
  const updated = updateScheduleTiming(form, "routeId", "route-2", { totalTime: 117 });
  assert.equal(updated.arrivalTime, "11:57");
});

test("overnight, month, year and leap-year rollovers use the next arrival date", () => {
  for (const [date, expectedDate] of [
    ["2026-10-02", "2026-10-03"],
    ["2026-10-31", "2026-11-01"],
    ["2026-12-31", "2027-01-01"],
    ["2028-02-28", "2028-02-29"],
    ["2028-02-29", "2028-03-01"],
  ]) {
    const updated = fillArrivalFromRoute({
      ...form, departureDate: date, departureTime: "23:30",
    }, route);
    assert.equal(updated.arrivalDate, expectedDate);
    assert.equal(updated.arrivalTime, "00:30");
  }
});

test("changing the departure date moves an overnight arrival to the correct date", () => {
  const overnight = { ...form, departureTime: "23:30", arrivalDate: "2026-10-03" };
  const updated = updateScheduleTiming(overnight, "departureDate", "2026-10-10", route);
  assert.equal(updated.arrivalDate, "2026-10-11");
  assert.equal(updated.arrivalTime, "00:30");
});

test("moving departure back to the morning removes a stale next-day arrival", () => {
  const overnight = { ...form, departureTime: "23:30", arrivalDate: "2026-10-03" };
  const updated = updateScheduleTiming(overnight, "departureTime", "08:00", route);
  assert.equal(updated.arrivalDate, "2026-10-02");
  assert.equal(updated.arrivalTime, "09:00");
});

test("durations longer than a day carry the whole duration into arrival", () => {
  const updated = fillArrivalFromRoute(form, { totalTime: 1500 });
  assert.equal(updated.arrivalDate, "2026-10-03");
  assert.equal(updated.arrivalTime, "11:00");
});

test("return arrival uses return departure without changing outbound timing", () => {
  const outbound = fillArrivalFromRoute(form, route);
  const returnForm = { departureDate: "2026-10-02", departureTime: "", arrivalTime: "" };
  const updated = updateScheduleTiming(returnForm, "departureTime", "16:30", route);
  assert.equal(updated.arrivalDate, "2026-10-02");
  assert.equal(updated.arrivalTime, "17:30");
  const overnight = updateScheduleTiming(updated, "departureTime", "23:30", route);
  assert.equal(overnight.arrivalDate, "2026-10-03");
  assert.equal(overnight.arrivalTime, "00:30");
  assert.equal(outbound.arrivalTime, "11:00");
});

test("recurring Edit Day uses its date field and retains the original service date", () => {
  const draft = { ...form, date: "2026-10-04", originalDate: "2026-10-04", instanceId: "day-1" };
  let updated = updateScheduleTiming(draft, "departureTime", "23:30", route, "date");
  assert.equal(updated.arrivalDate, "2026-10-05");
  updated = updateScheduleTiming(updated, "date", "2026-10-06", route, "date");
  assert.equal(updated.arrivalDate, "2026-10-07");
  assert.equal(updated.arrivalTime, "00:30");
  assert.equal(updated.originalDate, "2026-10-04");
  assert.equal(updated.instanceId, "day-1");
});

test("manual arrival edits and unrelated fields are preserved until departure changes", () => {
  let updated = fillArrivalFromRoute(form, route);
  updated = updateScheduleTiming(updated, "arrivalTime", "12:15", route);
  updated = updateScheduleTiming(updated, "driverId", "driver-2", route);
  assert.equal(updated.arrivalTime, "12:15");
  updated = updateScheduleTiming(updated, "arrivalDate", "2026-10-03", route);
  assert.equal(updated.arrivalDate, "2026-10-03");
  updated = updateScheduleTiming(updated, "departureTime", "11:30", route);
  assert.equal(updated.arrivalDate, "2026-10-02");
  assert.equal(updated.arrivalTime, "12:30");
});

test("incomplete and invalid departure inputs leave arrival unchanged", () => {
  for (const changes of [
    { departureDate: "" }, { departureTime: "" }, { departureDate: "2026-02-30" },
    { departureTime: "24:00" }, { departureTime: "10:65" }, { departureDate: "2026-13-01" },
  ]) {
    const draft = { ...form, ...changes };
    assert.equal(fillArrivalFromRoute(draft, route), draft);
  }
});

test("a missing duration retains the existing same-day date adjustment", () => {
  const updated = updateScheduleTiming(form, "departureDate", "2026-10-05", null);
  assert.equal(updated.arrivalDate, "2026-10-05");
  assert.equal(updated.arrivalTime, form.arrivalTime);
});

test("route resolution supports populated route IDs and generated return routes", () => {
  const reverse = { _id: "reverse-1", totalTime: 60 };
  const routes = [{ ...route, reverseRouteId: reverse }];
  assert.equal(findScheduleRoute(routes, route._id), routes[0]);
  assert.equal(findScheduleRoute(routes, { _id: route._id }), routes[0]);
  assert.equal(findScheduleRoute(routes, reverse._id), reverse);
  assert.equal(findScheduleRoute([], route), route);
  assert.equal(findScheduleRoute(routes, "unknown"), null);
  assert.equal(findScheduleRoute(routes, null), null);
});

test("already-calculated forms are returned unchanged", () => {
  const updated = fillArrivalFromRoute(form, route);
  assert.equal(fillArrivalFromRoute(updated, route), updated);
});
