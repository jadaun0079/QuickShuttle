import { createRouteStopKey, isFullChainRoute } from "./routeUtils.js"

const empty = (value) => value == null || String(value).trim() === ""
const zeroStart = (stop) => ({
  ...stop,
  distance_from_prev: 0,
  time_from_prev_mins: 0,
  price_from_prev: 0,
  price_from_start: 0,
})

export function moveRouteStop(stops, fromPosition, toPosition) {
  const positions = [fromPosition, toPosition].map((value) => empty(value) ? NaN : Number(value))
  if (positions.some((position) => !Number.isInteger(position) || position < 1 || position > stops.length)) {
    throw new Error(`Enter whole stop numbers between 1 and ${stops.length}.`)
  }
  const [from, to] = positions.map((position) => position - 1)
  if (from === to) return stops
  const next = [...stops]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next.map((stop, index) => index === 0 ? zeroStart(stop) : { ...stop, distance_from_prev: "" })
}

export function savedRouteStops(routes = []) {
  const catalogue = new Map()
  for (const route of routes) {
    const points = isFullChainRoute(route)
      ? route.stops
      : [route.source, ...(route.stops || []), route.destination]
    for (const point of points.filter(Boolean)) {
      const stopName = String(point.stopName || point.name || "").trim()
      if (!stopName || empty(point.lat) || empty(point.lng)) continue
      const lat = Number(point.lat), lng = Number(point.lng)
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue
      const displayStopName = String(point.displayStopName || stopName.split(",")[0]).trim()
      const city = String(point.city || "").trim()
      const sourceStopKey = String(point.stopKey || "").trim()
      const stopGroupId = String(point.stopGroupId || sourceStopKey).trim()
      const id = JSON.stringify([sourceStopKey, stopGroupId, stopName, displayStopName, city, lat, lng])
      if (!catalogue.has(id)) catalogue.set(id, {
        id, stopName, displayStopName, city, lat, lng, stopGroupId,
        routeName: String(route.routeName || "").trim(),
      })
    }
  }
  return [...catalogue.values()].sort((a, b) =>
    a.displayStopName.localeCompare(b.displayStopName) || a.city.localeCompare(b.city) || a.routeName.localeCompare(b.routeName))
}

export function fillRouteStopFromSaved(stop, saved) {
  return {
    ...stop,
    stopName: saved.stopName,
    displayStopName: saved.displayStopName,
    city: saved.city,
    lat: saved.lat,
    lng: saved.lng,
    stopGroupId: saved.stopGroupId,
    distance_from_prev: "",
  }
}

export function addSavedRouteStops(stops, selected) {
  if (!selected.length) return stops
  const additions = selected.map((saved) => fillRouteStopFromSaved({
    stopKey: createRouteStopKey(),
    time_from_prev_mins: "",
    price_from_prev: "",
    price_from_start: "",
  }, saved))
  const untouched = stops.length === 2 && stops.every((stop) =>
    ["stopName", "displayStopName", "city", "lat", "lng", "stopGroupId"].every((field) => empty(stop[field])) &&
    ["distance_from_prev", "time_from_prev_mins", "price_from_prev", "price_from_start"].every((field) => empty(stop[field]) || Number(stop[field]) === 0))
  const next = untouched
    ? [...additions, ...stops.slice(additions.length)]
    : [...stops.slice(0, -1), ...additions, { ...stops.at(-1), distance_from_prev: "" }]
  return next.map((stop, index) => index === 0 ? zeroStart(stop) : stop)
}
