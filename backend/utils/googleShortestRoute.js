/**
 * Google-recommended driving route between consecutive stops.
 * Primary: Routes API v2. Fallback: Legacy Directions API.
 */

const getMapsKey = () =>
  process.env.GOOGLE_MAPS_ROUTES_API_KEY?.trim() ||
  process.env.GOOGLE_MAPS_DIRECTIONS_API_KEY?.trim() ||
  "";

const metersToKm = (meters) =>
  Math.round((Number(meters || 0) / 1000) * 100) / 100;

const durationSecondsToMinutes = (seconds) =>
  Math.max(0, Math.round((Number(seconds || 0)) / 60));

const toLatLngWaypoint = (point) => ({
  location: {
    latLng: {
      latitude: Number(point.lat),
      longitude: Number(point.lng),
    },
  },
});

const decodeEncodedPolyline = (encoded) => {
  const polyline = String(encoded || "").trim();
  if (!polyline) return [];

  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < polyline.length) {
    let b;
    let shift = 0;
    let result = 0;

    do {
      b = polyline.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < polyline.length);

    const deltaLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += deltaLat;

    shift = 0;
    result = 0;

    do {
      b = polyline.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < polyline.length);

    const deltaLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += deltaLng;

    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }

  return points;
};

const encodePolyline = (points) => {
  let lastLat = 0;
  let lastLng = 0;
  let result = "";

  const encodeValue = (value) => {
    let v = value < 0 ? ~(value << 1) : value << 1;
    while (v >= 0x20) {
      result += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    result += String.fromCharCode(v + 63);
  };

  for (const p of points) {
    const lat = Math.round(Number(p.lat) * 1e5);
    const lng = Math.round(Number(p.lng) * 1e5);
    encodeValue(lat - lastLat);
    encodeValue(lng - lastLng);
    lastLat = lat;
    lastLng = lng;
  }

  return result;
};

const reverseEncodedPolyline = (encoded) => {
  const points = decodeEncodedPolyline(encoded);
  return points.length > 1 ? encodePolyline(points.reverse()) : String(encoded || "");
};

const stitchEncodedPolylines = (encodedList) => {
  const merged = [];
  for (const enc of encodedList) {
    const pts = decodeEncodedPolyline(enc);
    if (!pts.length) continue;
    if (merged.length && pts.length) {
      const last = merged[merged.length - 1];
      const first = pts[0];
      if (
        Math.abs(last.lat - first.lat) < 1e-6 &&
        Math.abs(last.lng - first.lng) < 1e-6
      ) {
        merged.push(...pts.slice(1));
        continue;
      }
    }
    merged.push(...pts);
  }
  return merged.length ? encodePolyline(merged) : "";
};

const requestLegacyDirectionsRoutes = async (origin, destination) => {
  const key = getMapsKey();
  if (!key) {
    throw new Error("Set GOOGLE_MAPS_DIRECTIONS_API_KEY in backend .env");
  }

  const params = new URLSearchParams({
    origin: `${origin.lat},${origin.lng}`,
    destination: `${destination.lat},${destination.lng}`,
    key,
    mode: "driving",
    alternatives: "false",
  });

  const url = `https://maps.googleapis.com/maps/api/directions/json?${params.toString()}`;
  const response = await fetch(url);
  const data = await response.json();
  if (data.status !== "OK" || !data.routes?.length) {
    throw new Error(data.error_message || data.status || "Directions failed");
  }
  return data.routes;
};

const requestShortestLegLegacy = async (origin, destination) => {
  const routes = await requestLegacyDirectionsRoutes(origin, destination);
  const route = routes[0];
  const leg = route?.legs?.[0];
  const meters = Number(leg?.distance?.value) || 0;
  if (!route || !leg || meters <= 0) {
    throw new Error("Directions failed");
  }
  const polyline = route?.overview_polyline;

  return {
    distanceKm: metersToKm(meters),
    durationMin: durationSecondsToMinutes(leg?.duration?.value),
    encodedPolyline:
      typeof polyline === "string" ? polyline : String(polyline?.points || ""),
  };
};

const requestShortestLegRoutesApi = async (origin, destination) => {
  const key = getMapsKey();
  if (!key) return null;

  const url = "https://routes.googleapis.com/directions/v2:computeRoutes";
  const body = {
    origin: toLatLngWaypoint(origin),
    destination: toLatLngWaypoint(destination),
    travelMode: "DRIVE",
    routingPreference: "TRAFFIC_AWARE_OPTIMAL",
    computeAlternativeRoutes: false,
    polylineEncoding: "ENCODED_POLYLINE",
    polylineQuality: "HIGH_QUALITY",
  };

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask":
        "routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline",
    },
    body: JSON.stringify(body),
  });

  const data = await response.json();
  if (!response.ok || data?.error) {
    return null;
  }

  const route = data?.routes?.[0];
  if (!route) return null;

  return {
    distanceKm: metersToKm(route.distanceMeters),
    durationMin: durationSecondsToMinutes(parseDurationSeconds(route.duration)),
    encodedPolyline: route?.polyline?.encodedPolyline || "",
  };
};

const parseDurationSeconds = (value) => {
  if (typeof value === "number") return Math.max(0, value);
  if (typeof value === "string") {
    const seconds = Number.parseFloat(value.replace(/s$/i, ""));
    return Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  }
  if (value && typeof value === "object") {
    return Math.max(0, Number(value.seconds) || 0);
  }
  return 0;
};

const mapGoogleManeuver = (rawManeuver) => {
  const maneuver = String(rawManeuver || "STRAIGHT").toUpperCase();
  if (maneuver === "DEPART") return { type: "depart", modifier: "straight" };
  if (maneuver === "ARRIVE") return { type: "arrive", modifier: "straight" };
  if (maneuver.includes("ROUNDABOUT")) return { type: "roundabout", modifier: "straight" };
  if (maneuver.includes("UTURN")) return { type: "turn", modifier: "uturn" };
  if (maneuver.includes("MERGE")) return { type: "merge", modifier: "straight" };

  const modifier = maneuver.includes("SLIGHT_LEFT")
    ? "slight left"
    : maneuver.includes("SLIGHT_RIGHT")
      ? "slight right"
      : maneuver.includes("SHARP_LEFT")
        ? "sharp left"
        : maneuver.includes("SHARP_RIGHT")
          ? "sharp right"
          : maneuver.includes("LEFT")
            ? "left"
            : maneuver.includes("RIGHT")
              ? "right"
              : "straight";
  return {
    type: maneuver.includes("FORK") ? "fork" : modifier === "straight" ? "continue" : "turn",
    modifier,
  };
};

const normalizeNavigationStep = (step) => {
  const instruction = String(step?.navigationInstruction?.instructions || "").trim();
  const maneuver = mapGoogleManeuver(step?.navigationInstruction?.maneuver);
  const latLng = step?.startLocation?.latLng;
  const latitude = Number(latLng?.latitude);
  const longitude = Number(latLng?.longitude);
  return {
    instruction: instruction || "Continue",
    distanceM: Math.max(0, Number(step?.distanceMeters) || 0),
    durationS: parseDurationSeconds(step?.staticDuration),
    ...maneuver,
    location:
      Number.isFinite(latitude) && Number.isFinite(longitude)
        ? { latitude, longitude }
        : null,
  };
};

const stripHtml = (value) =>
  String(value || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();

const mapLegacyManeuver = (rawManeuver) => {
  const maneuver = String(rawManeuver || "straight").toLowerCase();
  if (maneuver.includes("roundabout")) return { type: "roundabout", modifier: "straight" };
  if (maneuver.includes("uturn")) return { type: "turn", modifier: "uturn" };
  if (maneuver.includes("merge")) return { type: "merge", modifier: "straight" };
  const modifier = maneuver.includes("slight-left")
    ? "slight left"
    : maneuver.includes("slight-right")
      ? "slight right"
      : maneuver.includes("sharp-left")
        ? "sharp left"
        : maneuver.includes("sharp-right")
          ? "sharp right"
          : maneuver.includes("left")
            ? "left"
            : maneuver.includes("right")
              ? "right"
              : "straight";
  return { type: modifier === "straight" ? "continue" : "turn", modifier };
};

const requestNavigationRouteRoutesApi = async (origin, destination) => {
  const key = getMapsKey();
  if (!key) return null;

  const response = await fetch(
    "https://routes.googleapis.com/directions/v2:computeRoutes",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": [
          "routes.duration",
          "routes.distanceMeters",
          "routes.polyline.encodedPolyline",
          "routes.legs.steps.distanceMeters",
          "routes.legs.steps.staticDuration",
          "routes.legs.steps.navigationInstruction.instructions",
          "routes.legs.steps.navigationInstruction.maneuver",
          "routes.legs.steps.startLocation.latLng",
        ].join(","),
      },
      body: JSON.stringify({
        origin: toLatLngWaypoint(origin),
        destination: toLatLngWaypoint(destination),
        travelMode: "DRIVE",
        routingPreference: "TRAFFIC_AWARE_OPTIMAL",
        computeAlternativeRoutes: false,
        polylineEncoding: "ENCODED_POLYLINE",
        polylineQuality: "HIGH_QUALITY",
        languageCode: "en-US",
      }),
    },
  );

  const data = await response.json();
  if (!response.ok || data?.error || !data?.routes?.[0]) return null;
  const route = data.routes[0];
  return {
    encodedPolyline: route?.polyline?.encodedPolyline || "",
    distanceM: Math.max(0, Number(route?.distanceMeters) || 0),
    durationS: parseDurationSeconds(route?.duration),
    steps: (route?.legs || []).flatMap((leg) =>
      (leg?.steps || []).map(normalizeNavigationStep),
    ),
  };
};

const requestNavigationRouteLegacy = async (origin, destination) => {
  const routes = await requestLegacyDirectionsRoutes(origin, destination);
  const route = routes[0];
  const leg = route?.legs?.[0];
  if (!route || !leg) return null;
  const encodedPolyline = normalizeLegacyPolyline(route?.overview_polyline);
  return {
    encodedPolyline,
    distanceM: Math.max(0, Number(leg?.distance?.value) || 0),
    durationS: Math.max(0, Number(leg?.duration?.value) || 0),
    steps: (leg?.steps || []).map((step) => {
      const latitude = Number(step?.start_location?.lat);
      const longitude = Number(step?.start_location?.lng);
      return {
        instruction: stripHtml(step?.html_instructions) || "Continue",
        distanceM: Math.max(0, Number(step?.distance?.value) || 0),
        durationS: Math.max(0, Number(step?.duration?.value) || 0),
        ...mapLegacyManeuver(step?.maneuver),
        location:
          Number.isFinite(latitude) && Number.isFinite(longitude)
            ? { latitude, longitude }
            : null,
      };
    }),
  };
};

const normalizeLegacyPolyline = (polyline) =>
  typeof polyline === "string" ? polyline : String(polyline?.points || "");

const computeNavigationRoute = async (origin, destination) => {
  let route = null;
  try {
    route = await requestNavigationRouteRoutesApi(origin, destination);
  } catch {
    route = null;
  }
  if (!route) {
    route = await requestNavigationRouteLegacy(origin, destination);
  }
  if (!route?.encodedPolyline) throw new Error("Navigation route unavailable");
  return {
    coordinates: decodeEncodedPolyline(route.encodedPolyline).map((point) => ({
      latitude: point.lat,
      longitude: point.lng,
    })),
    distanceM: route.distanceM,
    durationS: route.durationS,
    steps: route.steps,
  };
};

/** One leg: previous stop → this stop using Google's recommended driving route. */
const requestShortestLeg = async (origin, destination) => {
  let routesApi = null;
  try {
    routesApi = await requestShortestLegRoutesApi(origin, destination);
  } catch {
    routesApi = null;
  }
  if (routesApi && routesApi.distanceKm > 0) return routesApi;
  return requestShortestLegLegacy(origin, destination);
};

/**
 * @param {{ lat: number, lng: number }[]} points ordered stops
 * @returns {Promise<{ legMetrics: { distanceKm: number, durationMin: number }[], polylineData: string }>}
 */
const computeShortestLegMetrics = async (points) => {
  const legMetrics = [{ distanceKm: 0, durationMin: 0 }];
  const polylines = [];

  for (let i = 1; i < points.length; i += 1) {
    const leg = await requestShortestLeg(points[i - 1], points[i]);
    legMetrics.push({
      distanceKm: Math.max(0, Number(leg.distanceKm) || 0),
      durationMin: Math.max(0, Math.round(Number(leg.durationMin) || 0)),
    });
    if (leg.encodedPolyline) polylines.push(leg.encodedPolyline);
  }

  return {
    legMetrics,
    polylineData: stitchEncodedPolylines(polylines),
  };
};

module.exports = {
  computeShortestLegMetrics,
  computeNavigationRoute,
  metersToKm,
  reverseEncodedPolyline,
};
