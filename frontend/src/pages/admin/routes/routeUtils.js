/** Full-chain routes store start→end in `stops` with first stop fare ₹0. */
export function createRouteStopKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  return `stop-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function buildCommuteFareRows(stops = [], savedRows = []) {
  const existing = new Map(
    (Array.isArray(savedRows) ? savedRows : []).map((row) => [
      `${String(row?.fromStopKey || "").trim()}:${String(row?.toStopKey || "").trim()}`,
      row,
    ])
  )
  const rows = []
  for (let fromIndex = 0; fromIndex < stops.length - 1; fromIndex += 1) {
    for (let toIndex = fromIndex + 1; toIndex < stops.length; toIndex += 1) {
      const fromStopKey = String(stops[fromIndex]?.stopKey || "").trim()
      const toStopKey = String(stops[toIndex]?.stopKey || "").trim()
      const prior = existing.get(`${fromStopKey}:${toStopKey}`) || {}
      rows.push({
        fromStopKey,
        toStopKey,
        oneWay: prior.oneWay ?? "",
        returnTrip: prior.returnTrip ?? "",
        monthly: prior.monthly ?? "",
      })
    }
  }
  return rows
}

export function serializeCommuteFareRows(rows = []) {
  const toAmount = (value) => {
    const amount = Number(value)
    return Number.isFinite(amount) && amount > 0 ? amount : null
  }
  return rows.map((row) => ({
    fromStopKey: String(row.fromStopKey || "").trim(),
    toStopKey: String(row.toStopKey || "").trim(),
    oneWay: toAmount(row.oneWay),
    returnTrip: toAmount(row.returnTrip),
    monthly: toAmount(row.monthly),
  }))
}

const COMMUTE_FARE_FIELDS = ["oneWay", "returnTrip", "monthly"]

const copyZoneFares = (fares = {}) => Object.fromEntries(
  COMMUTE_FARE_FIELDS.map((key) => [key, fares[key] ?? ""])
)

export function applyTwoZoneCommuteFares({
  rows = [],
  stops = [],
  splitAfterStop,
  zoneOneFares,
  zoneTwoFares,
  crossZoneFares,
}) {
  const boundary = Number(splitAfterStop)
  if (!Number.isInteger(boundary) || boundary < 1 || boundary >= stops.length) {
    throw new Error(`Zone split must be between stop 1 and stop ${Math.max(1, stops.length - 1)}.`)
  }

  const stopIndexByKey = new Map(
    stops.map((stop, index) => [String(stop?.stopKey || "").trim(), index + 1])
  )
  const zoneOne = copyZoneFares(zoneOneFares)
  const zoneTwo = copyZoneFares(zoneTwoFares)
  const crossZone = copyZoneFares(crossZoneFares)

  return rows.map((row) => {
    const fromIndex = stopIndexByKey.get(String(row?.fromStopKey || "").trim())
    const toIndex = stopIndexByKey.get(String(row?.toStopKey || "").trim())
    if (!fromIndex || !toIndex || fromIndex >= toIndex) return row

    if (toIndex <= boundary) return { ...row, ...zoneOne }
    if (fromIndex > boundary) return { ...row, ...zoneTwo }
    return { ...row, ...crossZone }
  })
}

export function isFullChainRoute(route) {
  const stops = route?.stops
  return Array.isArray(stops) && stops.length >= 2 && Number(stops[0].price_from_prev || 0) === 0
}

/** Short label for tables / lists: displayStopName when set, else first segment of long address */
export function stopDisplayLabel(stop) {
  const alias = String(stop?.displayStopName || "").trim()
  if (alias) return alias
  const raw = String(stop?.stopName || stop?.name || "").trim()
  if (!raw) return "—"
  return raw.split(",")[0].split(" - ")[0].split(" | ")[0].trim() || "—"
}

export function displayStartName(route) {
  if (isFullChainRoute(route)) return stopDisplayLabel(route.stops[0])
  const s = route?.source
  const alias = String(s?.displayStopName || "").trim()
  if (alias) return alias
  return String(s?.name || "").trim() || "—"
}

export function displayEndName(route) {
  if (isFullChainRoute(route)) return stopDisplayLabel(route.stops[route.stops.length - 1])
  const d = route?.destination
  const alias = String(d?.displayStopName || "").trim()
  if (alias) return alias
  return String(d?.name || "").trim() || "—"
}

export function displayTotalStops(route) {
  if (isFullChainRoute(route)) return route.stops.length
  return 2 + (route?.stops?.length || 0)
}

/**
 * Total fare from route start → end.
 * Commute routes use One Side fare for first→last stop pair.
 * Otherwise full-chain routes use cumulative `price_from_start` or summed per-leg fares.
 */
export function getRouteTotalFareInr(route) {
  if (!route) return null
  if (route?.commutePlansEnabled === true) {
    const list = Array.isArray(route.stops) && route.stops.length >= 2
      ? route.stops
      : null
    if (list) {
      const fromKey = String(list[0]?.stopKey || "").trim()
      const toKey = String(list[list.length - 1]?.stopKey || "").trim()
      const pair = (Array.isArray(route.commuteFaresByPair) ? route.commuteFaresByPair : []).find(
        (row) =>
          String(row?.fromStopKey || "").trim() === fromKey &&
          String(row?.toStopKey || "").trim() === toKey
      )
      const oneWay = Number(pair?.oneWay)
      if (Number.isFinite(oneWay) && oneWay > 0) return oneWay
    }
    const base = Number(route?.baseFare)
    if (Number.isFinite(base) && base > 0) return base
    return null
  }
  if (isFullChainRoute(route)) {
    const list = route.stops || []
    if (route?.fareFromStart === true) {
      const total = Number(list[list.length - 1]?.price_from_start)
      return Number.isFinite(total) && total >= 0 ? total : null
    }
    const total = list.reduce((acc, s) => acc + (Number(s?.price_from_prev) || 0), 0)
    return Number.isFinite(total) ? total : null
  }
  const base = Number(route?.baseFare)
  if (Number.isFinite(base) && base >= 0) return base
  const mids = route.stops || []
  if (mids.length) {
    const v = Number(mids[mids.length - 1]?.price_from_prev)
    if (Number.isFinite(v)) return v
  }
  return null
}

export function getRouteTotalFareCaption(route) {
  if (route?.commutePlansEnabled === true) return "Start → end One Side"
  return "Start → end cumulative"
}

/** Ordered stops with coordinates for map markers: start → pickups/drops → end. */
export function getOrderedStopsForMap(route) {
  if (!route) return []
  if (isFullChainRoute(route)) {
    return route.stops
      .map((s, i) => ({
        lat: Number(s.lat),
        lng: Number(s.lng),
        stopName: s.stopName || `Stop ${i + 1}`,
        displayStopName: String(s.displayStopName || "").trim() || stopDisplayLabel(s),
        kind: i === 0 ? "start" : i === route.stops.length - 1 ? "end" : "mid",
        order: i + 1,
      }))
      .filter((p) => !Number.isNaN(p.lat) && !Number.isNaN(p.lng))
  }
  const list = []
  if (route.source != null && route.source.lat != null) {
    list.push({
      lat: Number(route.source.lat),
      lng: Number(route.source.lng),
      stopName: route.source.name || "Start",
      displayStopName:
        String(route.source.displayStopName || "").trim() ||
        stopDisplayLabel({ name: route.source.name }),
      kind: "start",
      order: 1,
    })
  }
  let o = 2
  for (const s of route.stops || []) {
    list.push({
      lat: Number(s.lat),
      lng: Number(s.lng),
      stopName: s.stopName || `Pickup/Drop ${o - 1}`,
      displayStopName: String(s.displayStopName || "").trim() || stopDisplayLabel(s),
      kind: "mid",
      order: o,
    })
    o += 1
  }
  if (route.destination != null && route.destination.lat != null) {
    list.push({
      lat: Number(route.destination.lat),
      lng: Number(route.destination.lng),
      stopName: route.destination.name || "End",
      displayStopName:
        String(route.destination.displayStopName || "").trim() ||
        stopDisplayLabel({ name: route.destination.name }),
      kind: "end",
      order: o,
    })
  }
  return list.filter((p) => !Number.isNaN(p.lat) && !Number.isNaN(p.lng))
}

function derivePrevMins(stop) {
  if (stop.time_from_prev_mins != null && stop.time_from_prev_mins !== "") {
    return Number(stop.time_from_prev_mins) || 0
  }
  return 0
}

function derivePrevDistance(stop) {
  if (stop.distance_from_prev != null && stop.distance_from_prev !== "") {
    return Number(stop.distance_from_prev) || 0
  }
  return 0
}

function derivePrevFare(stop) {
  if (stop.price_from_prev != null && stop.price_from_prev !== "") {
    return Number(stop.price_from_prev) || 0
  }
  return 0
}

function deriveStartFare(stop) {
  if (stop.price_from_start != null && stop.price_from_start !== "") {
    return Number(stop.price_from_start) || 0
  }
  return 0
}

/** Editor state: ordered rows including start and end. */
export function routeToEditorStops(route) {
  const stops = route?.stops || []
  if (isFullChainRoute(route)) {
    let prevCumul = 0
    let prevDist = 0
    let prevFare = 0
    return stops.map((s, i) => {
      const prevMins = i === 0 ? 0 : derivePrevMins(s)
      const prevKm = i === 0 ? 0 : derivePrevDistance(s)
      const prevPrice = i === 0 ? 0 : derivePrevFare(s)
      const startPrice = i === 0 ? 0 : deriveStartFare(s)
      if (i > 0) prevCumul += prevMins
      if (i > 0) prevDist += prevKm
      if (i > 0) prevFare += prevPrice
      return {
        stopKey: String(s.stopKey || "").trim() || createRouteStopKey(),
        stopGroupId: String(s.stopGroupId || "").trim(),
        stopName: s.stopName || "",
        displayStopName: String(s.displayStopName ?? "").trim(),
        city: String(s.city ?? "").trim(),
        lat: s.lat,
        lng: s.lng,
        distance_from_prev: i === 0 ? 0 : prevKm,
        time_from_prev_mins: i === 0 ? 0 : prevMins,
        price_from_prev: i === 0 ? 0 : prevPrice,
        price_from_start: i === 0 ? 0 : startPrice,
      }
    })
  }
  let prevCumul = 0
  let prevDist = 0
  let prevFare = 0
  return [
    {
      stopKey: String(route?.source?.stopKey || "").trim() || createRouteStopKey(),
      stopGroupId: String(route?.source?.stopGroupId || "").trim(),
      stopName: route?.source?.name || "",
      displayStopName: String(route?.source?.displayStopName ?? "").trim(),
      city: String(route?.source?.city ?? "").trim(),
      lat: route?.source?.lat ?? "",
      lng: route?.source?.lng ?? "",
      distance_from_prev: 0,
      time_from_prev_mins: 0,
      price_from_prev: 0,
      price_from_start: 0,
    },
    ...stops.map((s) => {
      const prevMins = derivePrevMins(s)
      const prevKm = derivePrevDistance(s)
      const prevPrice = derivePrevFare(s)
      prevCumul += prevMins
      prevDist += prevKm
      prevFare += prevPrice
      return {
        stopKey: String(s.stopKey || "").trim() || createRouteStopKey(),
        stopGroupId: String(s.stopGroupId || "").trim(),
        stopName: s.stopName || "",
        displayStopName: String(s.displayStopName ?? "").trim(),
        city: String(s.city ?? "").trim(),
        lat: s.lat ?? "",
        lng: s.lng ?? "",
        distance_from_prev: prevKm,
        time_from_prev_mins: prevMins,
        price_from_prev: prevPrice,
        price_from_start: deriveStartFare(s),
      }
    }),
    {
      stopKey: String(route?.destination?.stopKey || "").trim() || createRouteStopKey(),
      stopGroupId: String(route?.destination?.stopGroupId || "").trim(),
      stopName: route?.destination?.name || "",
      displayStopName: String(route?.destination?.displayStopName ?? "").trim(),
      city: String(route?.destination?.city ?? "").trim(),
      lat: route?.destination?.lat ?? "",
      lng: route?.destination?.lng ?? "",
      distance_from_prev: "",
      time_from_prev_mins: (() => {
        const dest = route?.destination
        return derivePrevMins({ time_from_prev_mins: dest?.time_from_prev_mins })
      })(),
      price_from_prev: "",
      price_from_start: "",
    },
  ]
}
