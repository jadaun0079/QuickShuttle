const Schedule = require("../models/Schedule");
const { withRouteCumulativeFares } = require("../utils/routeFare");
const { presentPassengerRoute } = require("../utils/presentPassengerRoute");

const normalizeCity = (value) => String(value || "").trim().toLowerCase();

const parseJourneyDay = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return null;
  const [year, month, day] = String(value).split("-").map(Number);
  const start = new Date(year, month - 1, day, 0, 0, 0, 0);
  const end = new Date(year, month - 1, day, 23, 59, 59, 999);
  return { start, end };
};

const samePoint = (a, b) => {
  if (!a || !b) return false;
  const aName = String(a.stopName || a.name || "").trim().toLowerCase();
  const bName = String(b.stopName || b.name || "").trim().toLowerCase();
  return aName && bName && aName === bName;
};

const buildPoint = (point, sequence, type, fallback = {}) => {
  const pricePrev = Number(point?.price_from_prev ?? fallback.price_from_prev ?? 0);
  const priceFromStart = Number(point?.price_from_start ?? fallback.price_from_start ?? 0);
  const timePrev = Number(point?.time_from_prev_mins ?? fallback.time_from_prev_mins ?? 0);
  return {
    sequence,
    type,
    name: String(point?.displayStopName || point?.stopName || point?.name || "").trim(),
    fullName: String(point?.stopName || point?.name || "").trim(),
    city: String(point?.city || "").trim(),
    lat: point?.lat,
    lng: point?.lng,
    time_from_prev_mins: Number.isFinite(timePrev) ? timePrev : 0,
    price_from_prev: Number.isFinite(pricePrev) ? pricePrev : 0,
    price_from_start: Number.isFinite(priceFromStart) ? priceFromStart : 0,
  };
};

const withCumulativeMetrics = (points = [], fareFromStart = false) => {
  let cumTime = 0;
  const timedPoints = points.map((point, index) => {
    const timePrev = index === 0 ? 0 : Math.max(0, Number(point?.time_from_prev_mins) || 0);
    cumTime += timePrev;
    return {
      ...point,
      cumulative_time_mins: cumTime,
    };
  });
  return withRouteCumulativeFares(timedPoints, fareFromStart);
};

const getOrderedRoutePoints = (route) => {
  const source = route?.source || {};
  const destination = route?.destination || {};
  const stops = Array.isArray(route?.stops) ? route.stops : [];
  const isFullChain =
    stops.length >= 2 &&
    samePoint(stops[0], source) &&
    samePoint(stops[stops.length - 1], destination);

  if (isFullChain) {
    return stops.map((stop, index) =>
      buildPoint(
        stop,
        index,
        index === 0 ? "source" : index === stops.length - 1 ? "destination" : "stop",
      ),
    );
  }

  return [
    buildPoint(source, 0, "source", { price_from_prev: 0, time_from_prev_mins: 0 }),
    ...stops.map((stop, index) => buildPoint(stop, index + 1, "stop")),
    buildPoint(destination, stops.length + 1, "destination", {
      price_from_prev: 0,
      time_from_prev_mins: 0,
    }),
  ];
};

const addMinutes = (date, minutes) => {
  const base = new Date(date);
  return new Date(base.getTime() + Number(minutes || 0) * 60000);
};

const getSegmentPrice = (pickup, drop, route) => {
  const amount = Number(drop.cumulative_price || 0) - Number(pickup.cumulative_price || 0);
  if (route?.fareFromStart === true && Number.isFinite(amount)) return Math.max(0, amount);
  if (Number.isFinite(amount) && amount > 0) return amount;
  const baseFare = Number(route?.baseFare || 0);
  return Number.isFinite(baseFare) ? baseFare : 0;
};

const searchTrips = async (req, res) => {
  const { startCity, endCity, journeyDate } = req.query;
  const normalizedStartCity = normalizeCity(startCity);
  const normalizedEndCity = normalizeCity(endCity);
  const day = parseJourneyDay(journeyDate);

  if (!normalizedStartCity || !normalizedEndCity || !day) {
    return res.status(400).json({
      success: false,
      message: "startCity, endCity, and journeyDate are required.",
    });
  }

  const schedules = await Schedule.find({
    departureDate: { $gte: day.start, $lte: day.end },
    status: "ACTIVE",
    dutyStatus: { $nin: ["COMPLETED", "CANCELLED_BY_SYSTEM"] },
  })
    .sort({ departureDate: 1 })
    .populate("routeId")
    .populate("busId", "busName busNumber busType totalCapacity amenities")
    .populate("driverId", "name phone");

  const trips = schedules.reduce((acc, schedule) => {
    const route = schedule.routeId;
    if (!route || route.isActive === false) return acc;

    const points = withCumulativeMetrics(getOrderedRoutePoints(route), route?.fareFromStart === true);
    const startMatches = points.filter((point) => normalizeCity(point.city) === normalizedStartCity);
    const endMatches = points.filter((point) => normalizeCity(point.city) === normalizedEndCity);
    const pickupPoints = startMatches.filter((pickup) =>
      endMatches.some((drop) => pickup.sequence < drop.sequence),
    );
    const dropPoints = endMatches.filter((drop) =>
      startMatches.some((pickup) => pickup.sequence < drop.sequence),
    );

    if (!pickupPoints.length || !dropPoints.length) return acc;

    const firstPickup = pickupPoints[0];
    const firstDrop =
      dropPoints.find((drop) => firstPickup.sequence < drop.sequence) || dropPoints[0];
    const presentedRoute = presentPassengerRoute(route);
    const price = getSegmentPrice(firstPickup, firstDrop, route);
    const departureTime = addMinutes(schedule.departureDate, firstPickup.cumulative_time_mins);
    const arrivalTime =
      firstDrop.type === "destination" && !firstDrop.cumulative_time_mins
        ? schedule.arrivalDate
        : addMinutes(schedule.departureDate, firstDrop.cumulative_time_mins);

    acc.push({
      _id: schedule._id,
      scheduleId: schedule._id,
      routeId: route._id,
      routeName: route.routeName,
      bus: schedule.busId,
      driver: schedule.driverId,
      departureTime,
      arrivalTime,
      price,
      bookedSeats: schedule.bookedSeats || [],
      pickupPoints,
      dropPoints,
      route: presentedRoute,
    });

    return acc;
  }, []);

  return res.status(200).json({
    success: true,
    count: trips.length,
    data: trips,
  });
};

module.exports = {
  searchTrips,
};
