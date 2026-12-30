export const TRIP_STATUS = Object.freeze({
  SCHEDULED: "SCHEDULED",
  ONGOING: "ONGOING",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
});

export const MOBILE_APP_DOWNLOAD_URL =
  import.meta.env.VITE_PASSENGER_APP_DOWNLOAD_URL || "/download";

export const todayISO = () => toDateInputValue(new Date());

export const tomorrowISO = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return toDateInputValue(d);
};

export const formatIsoDateToDmy = (iso) => {
  if (!iso || typeof iso !== "string") return "";
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return "";
  return `${d}/${m}/${y}`;
};

export const toDateInputValue = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
};

export const getMainPointName = (value = "") => {
  const cleaned = String(value).trim().replace(/\s+/g, " ");
  if (!cleaned) return "";
  return cleaned.split(",")[0].split(" - ")[0].split(" | ")[0].trim();
};

export const getPointLabel = (point, fallback = "Stop") =>
  String(point?.displayStopName || point?.name || point?.stopName || "").trim() ||
  getMainPointName(point?.fullName || "") ||
  fallback;

export const getPointFullName = (point, fallback = "") =>
  String(point?.fullName || point?.stopName || point?.name || point?.displayStopName || fallback).trim();

export const formatFare = (value) => {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return "In App";
  return `Rs. ${Math.round(amount)}`;
};

export const formatDuration = (mins) => {
  const value = Math.round(Number(mins) || 0);
  if (!value) return "ETA in app";
  if (value < 60) return `${value} mins`;
  const hours = Math.floor(value / 60);
  const minutes = value % 60;
  return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
};

export const formatDateLabel = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};

export const formatTimeLabel = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Time TBA";
  return date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
};

export const getStatusMeta = (status) => {
  const normalized = String(status || TRIP_STATUS.SCHEDULED).toUpperCase();
  const statusMap = {
    [TRIP_STATUS.ONGOING]: {
      label: "Live Now",
      className: "border-blue-100 bg-blue-50 text-blue-700",
    },
    [TRIP_STATUS.SCHEDULED]: {
      label: "Scheduled",
      className: "border-emerald-100 bg-emerald-50 text-emerald-700",
    },
    [TRIP_STATUS.CANCELLED]: {
      label: "Cancelled",
      className: "border-rose-100 bg-rose-50 text-rose-700",
    },
    [TRIP_STATUS.COMPLETED]: {
      label: "Completed",
      className: "border-slate-200 bg-slate-50 text-slate-600",
    },
  };
  return statusMap[normalized] || statusMap[TRIP_STATUS.SCHEDULED];
};

const isPlainObject = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));

const samePoint = (a, b) => {
  const aName = String(a?.stopName || a?.name || a?.displayStopName || "").trim().toLowerCase();
  const bName = String(b?.stopName || b?.name || b?.displayStopName || "").trim().toLowerCase();
  return Boolean(aName && bName && aName === bName);
};

export const isFullChainRoute = (route) => {
  const stops = Array.isArray(route?.stops) ? route.stops : [];
  if (stops.length < 2) return false;
  return Number(stops[0]?.price_from_prev || 0) === 0 || (samePoint(stops[0], route?.source) && samePoint(stops[stops.length - 1], route?.destination));
};

export const getOrderedRoutePoints = (route) => {
  if (!route) return [];
  const stops = Array.isArray(route.stops) ? route.stops : [];
  const rawPoints = isFullChainRoute(route) ? stops : [route.source, ...stops, route.destination];

  return rawPoints
    .filter(Boolean)
    .map((point, index, list) => ({
      ...point,
      sequence: Number(point?.sequence ?? index),
      type: index === 0 ? "source" : index === list.length - 1 ? "destination" : "stop",
    }));
};

export const getRouteFareValue = (route) => {
  const points = getOrderedRoutePoints(route);
  if (route?.fareFromStart === true && points.length > 1) {
    const total = Number(points[points.length - 1]?.price_from_start);
    if (Number.isFinite(total) && total >= 0) return total;
  }
  if (route?.fareFromStart !== true) {
    const total = points.reduce((sum, point, index) => {
      if (index === 0) return sum;
      return sum + Math.max(0, Number(point?.price_from_prev) || 0);
    }, 0);
    if (Number.isFinite(total) && total > 0) return total;
  }
  const baseFare = Number(route?.baseFare);
  return Number.isFinite(baseFare) && baseFare >= 0 ? baseFare : 0;
};

export const getRouteDurationMins = (route) => {
  const totalTime = Number(route?.totalTime);
  if (Number.isFinite(totalTime) && totalTime > 0) return Math.round(totalTime);
  const total = getOrderedRoutePoints(route).reduce((sum, point, index) => {
    if (index === 0) return sum;
    return sum + Math.max(0, Number(point?.time_from_prev_mins) || 0);
  }, 0);
  return Number.isFinite(total) ? Math.round(total) : 0;
};

const getRouteFromTrip = (trip) => {
  if (isPlainObject(trip?.route)) return trip.route;
  if (isPlainObject(trip?.routeId)) return trip.routeId;
  if (isPlainObject(trip?.scheduleId?.routeId)) return trip.scheduleId.routeId;
  return {};
};

const getBusFromTrip = (trip) => {
  if (isPlainObject(trip?.bus)) return trip.bus;
  if (isPlainObject(trip?.busId)) return trip.busId;
  return {};
};

const getDriverFromTrip = (trip) => {
  if (isPlainObject(trip?.driver)) return trip.driver;
  if (isPlainObject(trip?.driverId)) return trip.driverId;
  return {};
};


const getDateDiffMins = (start, end) => {
  const startDate = new Date(start);
  const endDate = new Date(end);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return 0;
  return Math.max(0, Math.round((endDate.getTime() - startDate.getTime()) / 60000));
};

const addMinutes = (value, minutes) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Date(date.getTime() + Math.max(0, Number(minutes) || 0) * 60000).toISOString();
};

const withCumulativeMetrics = (points = [], fareFromStart = false) => {
  let cumulativeTime = 0;
  let cumulativePrice = 0;
  return points.map((point, index) => {
    if (index > 0) {
      cumulativeTime += Math.max(0, Number(point?.time_from_prev_mins) || 0);
      cumulativePrice = fareFromStart
        ? Math.max(0, Number(point?.price_from_start) || 0)
        : cumulativePrice + Math.max(0, Number(point?.price_from_prev) || 0);
    }
    return {
      ...point,
      cumulative_time_mins: cumulativeTime,
      cumulative_price: cumulativePrice,
    };
  });
};

/** Mirrors PassengerApp HomeScreen city search (synonyms + stop matching). */
export const CITY_SEARCH_SYNONYMS = [
  ["gurgaon", "gurugram"],
  ["bangalore", "bengaluru"],
  ["bombay", "mumbai"],
  ["calcutta", "kolkata"],
];

export const normalizeSearchText = (value) => String(value || "").trim().toLowerCase();

export const normalizeSearchWithSynonyms = (value) => {
  let v = normalizeSearchText(value);
  for (const [legacy, modern] of CITY_SEARCH_SYNONYMS) {
    v = v.replace(new RegExp(`\\b${legacy}\\b`, "g"), modern);
  }
  return v;
};

export const filterCityOptionsByQuery = (items, query) => {
  const source = Array.isArray(items) ? items : [];
  const normalizedQuery = normalizeSearchWithSynonyms(query);
  if (!normalizedQuery) return source;

  return source.filter((item) => {
    if (normalizeSearchWithSynonyms(item.city).includes(normalizedQuery)) return true;
    return (item.points || []).some((p) => normalizeSearchWithSynonyms(p).includes(normalizedQuery));
  });
};

export const findExactCityOption = (items, value) =>
  (Array.isArray(items) ? items : []).find(
    (item) => normalizeSearchWithSynonyms(item.city) === normalizeSearchWithSynonyms(value),
  );

const pointMatchesQuery = (point, query) => {
  const normalized = String(query || "").trim().toLowerCase();
  if (!normalized) return true;
  return [
    point?.city,
    point?.displayStopName,
    point?.name,
    point?.stopName,
    point?.fullName,
  ]
    .filter(Boolean)
    .some((value) => String(value).toLowerCase().includes(normalized));
};

const getSegmentFare = (pickup, drop, route) => {
  const segmentFare = Number(drop?.cumulative_price || 0) - Number(pickup?.cumulative_price || 0);
  if (route?.fareFromStart === true && Number.isFinite(segmentFare)) return Math.max(0, segmentFare);
  if (Number.isFinite(segmentFare) && segmentFare > 0) return segmentFare;
  return getRouteFareValue(route);
};

const buildCityLabel = (sourceCity, destinationCity) => {
  if (sourceCity && destinationCity && sourceCity.toLowerCase() !== destinationCity.toLowerCase()) {
    return `${sourceCity} to ${destinationCity}`;
  }
  return sourceCity || destinationCity || "QuickShuttle";
};

const normalizeTripBase = ({ trip, route, bus, driver, sourcePoint, destinationPoint, fareValue, departure, arrival, index }) => {
  const points = getOrderedRoutePoints(route);
  const sourceLabel = getPointLabel(sourcePoint, "Pickup");
  const destinationLabel = getPointLabel(destinationPoint, "Drop");
  const stopLabels = points.slice(1, -1).map((point) => getPointLabel(point)).filter(Boolean);
  const bookedSeats = Array.isArray(trip?.bookedSeats)
    ? trip.bookedSeats
    : Array.isArray(trip?.scheduleId?.bookedSeats)
      ? trip.scheduleId.bookedSeats
      : [];
  const totalCapacity = Number(bus?.totalCapacity) || 0;
  const durationMins = getRouteDurationMins(route) || getDateDiffMins(departure, arrival);
  const statusMeta = getStatusMeta(trip?.status);
  const sourceCity = String(sourcePoint?.city || route?.source?.city || "").trim();
  const destinationCity = String(destinationPoint?.city || route?.destination?.city || "").trim();
  const routeName = String(route?.routeName || `${sourceLabel} to ${destinationLabel}`).trim();
  const ratingValue = Number(trip?.rating || bus?.averageRating || driver?.averageRating || 0);
  const ratingCount = Number(trip?.ratingCount || bus?.totalRatings || driver?.totalRatings || 0);

  return {
    id: String(trip?._id || trip?.scheduleId?._id || `${routeName}-${index}`),
    scheduleId: String(trip?.scheduleId?._id || trip?.scheduleId || trip?._id || ""),
    routeId: String(route?._id || trip?.routeId?._id || trip?.routeId || ""),
    routeName,
    sourceLabel,
    destinationLabel,
    sourceFull: getPointFullName(sourcePoint, sourceLabel),
    destinationFull: getPointFullName(destinationPoint, destinationLabel),
    sourceCity,
    destinationCity,
    cityLabel: buildCityLabel(sourceCity, destinationCity),
    stopLabels,
    stopsCount: points.length || Math.max(stopLabels.length + 2, 2),
    fareValue: Number(fareValue) || 0,
    fareLabel: formatFare(fareValue),
    durationMins,
    durationLabel: formatDuration(durationMins),
    departure,
    arrival,
    tripDateISO: toDateInputValue(departure) || todayISO(),
    tripDate: formatDateLabel(departure),
    tripTime: formatTimeLabel(departure),
    arrivalTime: formatTimeLabel(arrival),
    status: String(trip?.status || TRIP_STATUS.SCHEDULED).toUpperCase(),
    statusLabel: statusMeta.label,
    statusClass: statusMeta.className,
    busName: String(bus?.busName || "QuickShuttle Coach").trim(),
    busNumber: String(bus?.busNumber || "").trim(),
    busType: String(bus?.busType || "AC Shuttle").trim(),
    amenities: Array.isArray(bus?.amenities) ? bus.amenities.filter(Boolean).slice(0, 5) : [],
    totalCapacity,
    bookedCount: bookedSeats.length,
    availableSeats: totalCapacity ? Math.max(0, totalCapacity - bookedSeats.length) : null,
    driverName: String(driver?.name || "").trim(),
    ratingValue: Number.isFinite(ratingValue) ? ratingValue : 0,
    ratingCount: Number.isFinite(ratingCount) ? ratingCount : 0,
    searchBlob: [
      routeName,
      sourceLabel,
      destinationLabel,
      sourceCity,
      destinationCity,
      getPointFullName(sourcePoint),
      getPointFullName(destinationPoint),
      ...stopLabels,
      bus?.busName,
      bus?.busNumber,
      bus?.busType,
      ...(Array.isArray(bus?.amenities) ? bus.amenities : []),
      trip?.status,
    ]
      .join(" ")
      .toLowerCase(),
  };
};

export const normalizeScheduledTrip = (trip, index = 0) => {
  const route = getRouteFromTrip(trip);
  const bus = getBusFromTrip(trip);
  const driver = getDriverFromTrip(trip);
  const points = getOrderedRoutePoints(route);
  const departure = trip?.plannedDepartureTime || trip?.date || trip?.departureDate;
  const arrival = trip?.plannedArrivalTime || trip?.arrivalDate;
  return normalizeTripBase({
    trip,
    route,
    bus,
    driver,
    sourcePoint: points[0] || route?.source || {},
    destinationPoint: points[points.length - 1] || route?.destination || {},
    fareValue: getRouteFareValue(route),
    departure,
    arrival,
    index,
  });
};

export const normalizeSearchTrip = (trip, index = 0) => {
  const route = getRouteFromTrip(trip);
  const bus = getBusFromTrip(trip);
  const driver = getDriverFromTrip(trip);
  const points = getOrderedRoutePoints(route);
  const pickupPoints = Array.isArray(trip?.pickupPoints) ? trip.pickupPoints : [];
  const dropPoints = Array.isArray(trip?.dropPoints) ? trip.dropPoints : [];
  const sourcePoint = pickupPoints[0] || points[0] || route?.source || {};
  const destinationPoint = dropPoints.find((drop) => Number(drop?.sequence) > Number(sourcePoint?.sequence)) || dropPoints[0] || points[points.length - 1] || route?.destination || {};
  const fareValue = Number(trip?.price) || getRouteFareValue(route);
  const normalized = normalizeTripBase({
    trip: { ...trip, status: trip?.status || TRIP_STATUS.SCHEDULED },
    route,
    bus,
    driver,
    sourcePoint,
    destinationPoint,
    fareValue,
    departure: trip?.departureTime,
    arrival: trip?.arrivalTime,
    index,
  });

  return {
    ...normalized,
    pickupPoints: pickupPoints.map((point) => getPointLabel(point)).filter(Boolean),
    dropPoints: dropPoints.map((point) => getPointLabel(point)).filter(Boolean),
  };
};

export const normalizeScheduledTripForSearch = (trip, { startCity = "", endCity = "" } = {}, index = 0) => {
  const route = getRouteFromTrip(trip);
  const bus = getBusFromTrip(trip);
  const driver = getDriverFromTrip(trip);
  const points = withCumulativeMetrics(getOrderedRoutePoints(route), route?.fareFromStart === true);
  const pickupMatches = points.filter((point) => pointMatchesQuery(point, startCity));
  const dropMatches = points.filter((point) => pointMatchesQuery(point, endCity));
  const sourcePoint =
    pickupMatches.find((pickup) => dropMatches.some((drop) => pickup.sequence < drop.sequence)) ||
    pickupMatches[0] ||
    points[0] ||
    route?.source ||
    {};
  const destinationPoint =
    dropMatches.find((drop) => Number(sourcePoint?.sequence) < Number(drop?.sequence)) ||
    dropMatches[0] ||
    points[points.length - 1] ||
    route?.destination ||
    {};
  const baseDeparture = trip?.plannedDepartureTime || trip?.date || trip?.departureDate;
  const departure = addMinutes(baseDeparture, sourcePoint?.cumulative_time_mins);
  const arrival = addMinutes(baseDeparture, destinationPoint?.cumulative_time_mins);
  const fareValue = getSegmentFare(sourcePoint, destinationPoint, route);
  const normalized = normalizeTripBase({
    trip,
    route,
    bus,
    driver,
    sourcePoint,
    destinationPoint,
    fareValue,
    departure,
    arrival: arrival || trip?.plannedArrivalTime || trip?.arrivalDate,
    index,
  });

  return {
    ...normalized,
    pickupPoints: pickupMatches.map((point) => getPointLabel(point)).filter(Boolean),
    dropPoints: dropMatches.map((point) => getPointLabel(point)).filter(Boolean),
  };
};

const uniquePushPointLabel = (list, label) => {
  const next = String(label || "").trim();
  if (!next) return;
  if (!list.some((item) => normalizeSearchText(item) === normalizeSearchText(next))) {
    list.push(next);
  }
};

/** Passenger-style preview of stops under a city bucket */
const getCityBucketSummary = (points = []) => {
  const arr = Array.isArray(points) ? points : [];
  if (!arr.length) return "";
  const preview = arr.slice(0, 3).join(" | ");
  return arr.length > 3 ? `${preview} +${arr.length - 3} more` : preview;
};

export const buildCityOptionsFromRoutes = (routes = [], mode) => {
  const cityMap = new Map();
  routes.forEach((route) => {
    const points = getOrderedRoutePoints(route);
    const searchablePoints = mode === "source" ? points.slice(0, -1) : points.slice(1);

    searchablePoints.forEach((point) => {
      const label = getPointLabel(point, "");
      const cityRaw = String(point?.city || "").trim();
      const displayCity = cityRaw || getMainPointName(label) || label;
      if (!displayCity || !label) return;
      const key = normalizeSearchText(displayCity);
      const item = cityMap.get(key) || { city: displayCity, points: [] };
      uniquePushPointLabel(item.points, label);
      cityMap.set(key, item);
    });
  });
  return [...cityMap.values()]
    .map((item) => ({
      ...item,
      summary: getCityBucketSummary(item.points),
    }))
    .sort((a, b) => a.city.localeCompare(b.city));
};

export const buildCityListFromRoutes = (routes = []) => {
  const cities = new Set();
  routes.forEach((route) => {
    getOrderedRoutePoints(route).forEach((point) => {
      const label = getPointLabel(point, "");
      const city = String(point?.city || "").trim();
      const display = city || getMainPointName(label) || label;
      if (display) cities.add(display);
    });
  });
  return [...cities].sort((a, b) => a.localeCompare(b));
};

export const buildRouteOptions = (routes = []) => {
  const seen = new Set();
  return routes.reduce((acc, route) => {
    const points = getOrderedRoutePoints(route);
    const source = points[0] || route?.source;
    const destination = points[points.length - 1] || route?.destination;
    const sourceCity = String(source?.city || "").trim();
    const destinationCity = String(destination?.city || "").trim();
    if (!sourceCity || !destinationCity) return acc;

    const key = `${sourceCity.toLowerCase()}::${destinationCity.toLowerCase()}`;
    if (seen.has(key)) return acc;
    seen.add(key);
    acc.push({
      id: String(route?._id || key),
      source: { city: sourceCity, label: getPointLabel(source, sourceCity) },
      destination: { city: destinationCity, label: getPointLabel(destination, destinationCity) },
      routeName: route?.routeName || `${sourceCity} to ${destinationCity}`,
    });
    return acc;
  }, []);
};
