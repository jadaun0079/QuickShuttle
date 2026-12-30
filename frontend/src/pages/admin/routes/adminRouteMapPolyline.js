/**
 * Road polyline split for admin preview — same geometry rules as driver app
 * (`splitPolylineAtStops` in QuickShuttle-driver-app). Points use { lat, lng }.
 */

const clampIndex = (value, max) => {
  const num = Number(value)
  if (!Number.isInteger(num) || num < 0) return 0
  if (num > max) return max
  return num
}

const toLatLng = (stop) => {
  const lat = Number(stop?.lat ?? stop?.latitude)
  const lng = Number(stop?.lng ?? stop?.longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { lat, lng }
}

const haversineDistSq = (a, b) => {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLng = ((b.lng - a.lng) * Math.PI) / 180
  const lat1 = (a.lat * Math.PI) / 180
  const lat2 = (b.lat * Math.PI) / 180
  return (
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  )
}

const findNearestPolylineIndex = (polyline, target) => {
  let bestIdx = 0
  let bestDist = Infinity
  for (let i = 0; i < polyline.length; i++) {
    const d = haversineDistSq(polyline[i], target)
    if (d < bestDist) {
      bestDist = d
      bestIdx = i
    }
  }
  return bestIdx
}

/** Decode a Google encoded polyline into coordinates accepted by Google Maps. */
export function decodeGooglePolylinePath(encoded) {
  if (
    encoded == null ||
    typeof window === "undefined" ||
    !window.google?.maps?.geometry?.encoding
  ) {
    return []
  }

  try {
    const raw =
      typeof encoded === "string"
        ? encoded.trim()
        : String(encoded?.points || "").trim()
    if (!raw) return []

    const coordinates = []
    window.google.maps.geometry.encoding.decodePath(raw).forEach((point) => {
      const lat = typeof point.lat === "function" ? point.lat() : point.lat
      const lng = typeof point.lng === "function" ? point.lng() : point.lng
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        coordinates.push({ lat, lng })
      }
    })
    return coordinates
  } catch {
    return []
  }
}

/**
 * @param {{ lat: number, lng: number }[]} polyline
 * @param {Array<{ lat: number, lng: number }>} stops
 * @param {number} currentStopIndex - preview uses 0 (journey start → first leg green)
 */
export function splitPolylineAtStopsForPreview(polyline, stops, currentStopIndex = 0) {
  const fullLine = Array.isArray(polyline) ? polyline : []
  if (fullLine.length < 2) {
    return { passedCoords: [], currentCoords: fullLine, futureCoords: [] }
  }

  const stopList = (Array.isArray(stops) ? stops : []).map(toLatLng).filter(Boolean)
  if (!stopList.length) {
    return { passedCoords: [], currentCoords: fullLine, futureCoords: [] }
  }

  const maxIdx = stopList.length - 1
  const idx = clampIndex(currentStopIndex, maxIdx)

  const stopPolyIndices = stopList.map((stop) => findNearestPolylineIndex(fullLine, stop))

  for (let i = 1; i < stopPolyIndices.length; i++) {
    if (stopPolyIndices[i] < stopPolyIndices[i - 1]) {
      stopPolyIndices[i] = stopPolyIndices[i - 1]
    }
  }

  const prevPolyIdx = idx > 0 ? stopPolyIndices[idx - 1] : 0
  const curPolyIdx = stopPolyIndices[idx]

  const passedCoords = idx > 0 ? fullLine.slice(0, prevPolyIdx + 1) : []

  const currentCoords = fullLine.slice(idx > 0 ? prevPolyIdx : 0, curPolyIdx + 1)

  const futureCoords = curPolyIdx < fullLine.length - 1 ? fullLine.slice(curPolyIdx) : []

  return { passedCoords, currentCoords, futureCoords }
}

/** Driver-style stop ring: grey = passed, green = next, yellow = upcoming */
export const PREVIEW_STOP_STATE = Object.freeze({
  PASSED: "PASSED",
  NEXT: "NEXT",
  FUTURE: "FUTURE",
})

export function resolvePreviewStopState(stopIndex, currentStopIndex, totalStops) {
  const maxIndex = Math.max(Number(totalStops) - 1, 0)
  const normalizedCurrent = clampIndex(currentStopIndex, maxIndex)
  const n = Number(stopIndex)
  if (!Number.isInteger(n) || n < 0) return PREVIEW_STOP_STATE.FUTURE
  if (n < normalizedCurrent) return PREVIEW_STOP_STATE.PASSED
  if (n === normalizedCurrent) return PREVIEW_STOP_STATE.NEXT
  return PREVIEW_STOP_STATE.FUTURE
}

export const ROUTE_POLYLINE_COLORS = {
  passed: "#94A3B8",
  current: "#22C55E",
  future: "#FACC15",
}
