import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useJsApiLoader, GoogleMap, Marker, Polyline, InfoWindow } from "@react-google-maps/api"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { adminApi } from "@/lib/api"
import { getMapsJavaScriptKey, GOOGLE_MAPS_JS_LOADER_SHARED } from "./googleMapsEnv"
import {
  decodeGooglePolylinePath,
  PREVIEW_STOP_STATE,
  ROUTE_POLYLINE_COLORS,
  resolvePreviewStopState,
  splitPolylineAtStopsForPreview,
} from "./adminRouteMapPolyline"
import { getOrderedStopsForMap, stopDisplayLabel } from "./routeUtils"

/** Preview = journey just started (`current_stop_index` 0): grey none, green first leg, yellow rest — matches driver map logic. */
const PREVIEW_CURRENT_STOP_INDEX = 0

function stopsToStraightPath(stops) {
  return stops.map((s) => ({ lat: s.lat, lng: s.lng }))
}

function markerTitle(s) {
  const label = stopDisplayLabel(s)
  if (s.kind === "start") return `Start — ${label}`
  if (s.kind === "end") return `End — ${label}`
  return `Stop ${s.order} — ${label}`
}

function markerLabelText(s) {
  if (s.kind === "start") return "S"
  if (s.kind === "end") return "E"
  return String(s.order)
}

function RouteMapBody({ route }) {
  const apiKey = getMapsJavaScriptKey()
  const { isLoaded, loadError } = useJsApiLoader({
    ...GOOGLE_MAPS_JS_LOADER_SHARED,
    googleMapsApiKey: apiKey,
  })

  const stops = useMemo(() => getOrderedStopsForMap(route), [route])
  const stopsKey = useMemo(() => stops.map((s) => `${s.lat},${s.lng}`).join("|"), [stops])

  const [resolvedPath, setResolvedPath] = useState([])
  const [pathKind, setPathKind] = useState("idle") // idle | stored | roads | straight | error
  const [pathLoading, setPathLoading] = useState(false)
  const [infoStop, setInfoStop] = useState(null)
  const mapRef = useRef(null)
  const [, setMapNonce] = useState(0)

  const startName = stops[0]?.displayStopName || stops[0]?.stopName || "—"
  const endName = stops[stops.length - 1]?.displayStopName || stops[stops.length - 1]?.stopName || "—"

  useEffect(() => {
    if (!isLoaded || !route) return
    let cancelled = false

    const straight = stops.length >= 2 ? stopsToStraightPath(stops) : []
    const stored = decodeGooglePolylinePath(route.polylineData)

    if (stored.length >= 2) {
      setResolvedPath(stored)
      setPathKind("stored")
      setPathLoading(false)
      return
    }

    if (stops.length < 2) {
      setResolvedPath([])
      setPathKind("idle")
      setPathLoading(false)
      return
    }

    setPathLoading(true)
    setPathKind("roads")
    setResolvedPath(straight)

    const origin = { lat: stops[0].lat, lng: stops[0].lng }
    const destination = { lat: stops[stops.length - 1].lat, lng: stops[stops.length - 1].lng }
    const waypoints = stops.slice(1, -1).map((s) => ({ lat: s.lat, lng: s.lng }))

    ;(async () => {
      try {
        const res = await adminApi.getDirectionsRoute({ origin, destination, waypoints })
        if (cancelled) return
        if (res.success && res.route?.overview_polyline?.points) {
          const road = decodeGooglePolylinePath(res.route.overview_polyline.points)
          if (road.length >= 2) {
            setResolvedPath(road)
            setPathKind("roads")
          } else {
            setResolvedPath(straight)
            setPathKind("straight")
          }
        } else {
          setResolvedPath(straight)
          setPathKind("straight")
        }
      } catch {
        if (!cancelled) {
          setResolvedPath(straight)
          setPathKind("error")
        }
      } finally {
        if (!cancelled) setPathLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [isLoaded, route._id, route.polylineData, stopsKey, stops.length])

  const displayPath = resolvedPath.length >= 2 ? resolvedPath : stops.length >= 2 ? stopsToStraightPath(stops) : []

  const { passedCoords, currentCoords, futureCoords } = useMemo(() => {
    if (displayPath.length < 2 || !stops.length) {
      return { passedCoords: [], currentCoords: displayPath, futureCoords: [] }
    }
    return splitPolylineAtStopsForPreview(displayPath, stops, PREVIEW_CURRENT_STOP_INDEX)
  }, [displayPath, stops])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !window.google?.maps) return
    if (displayPath.length < 2 && stops.length === 0) return

    const bounds = new window.google.maps.LatLngBounds()
    displayPath.forEach((p) => bounds.extend(p))
    stops.forEach((s) => bounds.extend({ lat: s.lat, lng: s.lng }))
    try {
      map.fitBounds(bounds, { top: 72, right: 56, bottom: 56, left: 56 })
    } catch {
      if (stops[0]) map.setCenter({ lat: stops[0].lat, lng: stops[0].lng })
      map.setZoom(11)
    }
  }, [displayPath, stops, isLoaded])

  const defaultCenter = useMemo(() => {
    if (stops[0]) return { lat: stops[0].lat, lng: stops[0].lng }
    return { lat: 22.5, lng: 79.0 }
  }, [stops])

  const onMapLoad = useCallback(
    (map) => {
      mapRef.current = map
      setMapNonce((n) => n + 1)
    },
    []
  )

  const polylineBase = useMemo(
    () => ({
      geodesic: true,
      strokeOpacity: 0.95,
    }),
    []
  )

  const currentLegArrowIcons = useMemo(() => {
    if (!isLoaded || !window.google?.maps || currentCoords.length < 2) return undefined
    return [
      {
        icon: {
          path: window.google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
          scale: 3.2,
          strokeColor: "#15803D",
          fillColor: "#15803D",
          fillOpacity: 1,
        },
        offset: "0",
        repeat: "110px",
      },
    ]
  }, [isLoaded, currentCoords])

  const pathHint = useMemo(() => {
    if (pathLoading) return "Loading driving path from server…"
    const leg =
      "Grey = completed leg, green = current leg to next stop, yellow = remaining route (same colours as driver app)."
    switch (pathKind) {
      case "stored":
        return `Saved road polyline. ${leg}`
      case "roads":
        return `Live driving route from Google. ${leg}`
      case "straight":
        return `Straight lines between stops — edit the route and use “Recompute distances” to save a road path. ${leg}`
      case "error":
        return `Directions failed — straight fallback. ${leg}`
      default:
        return leg
    }
  }, [pathKind, pathLoading])

  if (loadError) {
    return (
      <p className="text-sm text-destructive">
        Could not load Google Maps. Check your Maps JavaScript API key, billing, and HTTP referrer for this site.
      </p>
    )
  }

  if (!isLoaded) {
    return <p className="py-16 text-center text-sm text-muted-foreground">Loading map…</p>
  }

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm">
        <p className="font-medium text-foreground">
          <span className="text-emerald-700 dark:text-emerald-400">From:</span> {startName}
          <span className="mx-2 text-muted-foreground">→</span>
          <span className="text-red-700 dark:text-red-400">To:</span> {endName}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {stops.length} stop{stops.length === 1 ? "" : "s"} · Bus travels in order: 1, 2, 3… then end
        </p>
        {pathHint ? <p className="mt-2 border-t border-border pt-2 text-xs leading-relaxed text-muted-foreground">{pathHint}</p> : null}
      </div>

      <div className="relative overflow-hidden rounded-lg border border-border">
        {pathLoading ? (
          <div className="absolute right-3 top-3 z-10 rounded-md bg-background/90 px-2 py-1 text-xs font-medium shadow-sm backdrop-blur">
            Loading route…
          </div>
        ) : null}
        <GoogleMap
          mapContainerStyle={{ width: "100%", height: "min(520px, 62vh)" }}
          center={defaultCenter}
          zoom={stops.length ? 10 : 5}
          onLoad={onMapLoad}
          options={{ streetViewControl: false, mapTypeControl: true, fullscreenControl: true }}
        >
          {passedCoords.length >= 2 && (
            <Polyline
              path={passedCoords}
              options={{
                ...polylineBase,
                strokeColor: ROUTE_POLYLINE_COLORS.passed,
                strokeWeight: 5,
                zIndex: 1,
              }}
            />
          )}
          {currentCoords.length >= 2 && (
            <Polyline
              path={currentCoords}
              options={{
                ...polylineBase,
                strokeColor: ROUTE_POLYLINE_COLORS.current,
                strokeWeight: 6,
                zIndex: 3,
                icons: currentLegArrowIcons,
              }}
            />
          )}
          {futureCoords.length >= 2 && (
            <Polyline
              path={futureCoords}
              options={{
                ...polylineBase,
                strokeColor: ROUTE_POLYLINE_COLORS.future,
                strokeWeight: 5,
                zIndex: 2,
              }}
            />
          )}
          {stops.map((s, i) => {
            const state = resolvePreviewStopState(i, PREVIEW_CURRENT_STOP_INDEX, stops.length)
            const zIndex =
              state === PREVIEW_STOP_STATE.NEXT ? 80 : state === PREVIEW_STOP_STATE.PASSED ? 30 : 50
            const fill =
              state === PREVIEW_STOP_STATE.PASSED
                ? "#94A3B8"
                : state === PREVIEW_STOP_STATE.NEXT
                  ? "#22C55E"
                  : "#FACC15"
            const icon =
              isLoaded && window.google?.maps
                ? {
                    path: window.google.maps.SymbolPath.CIRCLE,
                    scale: s.kind === "start" || s.kind === "end" ? 10 : 8,
                    fillColor: fill,
                    fillOpacity: 1,
                    strokeColor: "#FFFFFF",
                    strokeWeight: 2.5,
                  }
                : undefined
            return (
              <Marker
                key={`${s.lat}-${s.lng}-${i}`}
                position={{ lat: s.lat, lng: s.lng }}
                title={markerTitle(s)}
                zIndex={zIndex}
                onClick={() => setInfoStop(s)}
                label={{
                  text: markerLabelText(s),
                  color: state === PREVIEW_STOP_STATE.FUTURE ? "#713F12" : "#FFFFFF",
                  fontSize: "11px",
                  fontWeight: "800",
                }}
                icon={icon}
              />
            )
          })}
          {infoStop ? (
            <InfoWindow
              position={{ lat: infoStop.lat, lng: infoStop.lng }}
              onCloseClick={() => setInfoStop(null)}
            >
              <div className="max-w-[240px] p-1 text-sm text-gray-900">
                <p className="font-semibold">
                  {infoStop.kind === "start"
                    ? "Start"
                    : infoStop.kind === "end"
                      ? "End"
                      : `Stop ${infoStop.order}`}
                </p>
                <p className="mt-0.5">{stopDisplayLabel(infoStop)}</p>
                <p className="mt-1 text-xs text-gray-600">
                  Order in route: {infoStop.order} of {stops.length}
                </p>
              </div>
            </InfoWindow>
          ) : null}
        </GoogleMap>
      </div>

      <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-1 w-8 rounded-full bg-[#94A3B8]" />
          Grey route (passed)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-1.5 w-8 rounded-full bg-[#22C55E]" />
          Green leg (current)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-1 w-8 rounded-full bg-[#FACC15]" />
          Yellow (upcoming)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-white bg-[#22C55E] shadow-sm" />
          Stop marker (green = next)
        </span>
      </div>

      <ol className="max-h-40 list-decimal space-y-1 overflow-y-auto pl-5 text-sm text-muted-foreground">
        {stops.map((s) => (
          <li key={`${s.order}-${s.stopName}`}>
            <span className="font-medium text-foreground">{stopDisplayLabel(s)}</span>
            <span className="ml-2 text-xs">
              — {s.kind === "start" ? "start" : s.kind === "end" ? "end" : "pickup/drop"}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Dialog: route on a map with blue polyline and stop markers. */
export function RouteMapPreviewDialog({ route, open, onOpenChange }) {
  const key = getMapsJavaScriptKey()
  const stopsText = useMemo(() => (route ? getOrderedStopsForMap(route) : []), [route])

  if (!route) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{route.routeName}</DialogTitle>
          <DialogDescription>
            Driver app jaisa: teen rang ki road line (grey / green / yellow) + rang-baddhe stop markers. Saved polyline ya live Directions.
          </DialogDescription>
        </DialogHeader>
        {!key ? (
          <div className="space-y-2 text-sm text-muted-foreground">
            <p>
              Set <code className="rounded bg-muted px-1">VITE_GOOGLE_MAPS_JS_API_KEY</code> in{" "}
              <code className="rounded bg-muted px-1">frontend/.env</code> to load the map preview. Restart Vite after
              changing env.
            </p>
            <ul className="list-inside list-decimal space-y-1 border-t border-border pt-3">
              {stopsText.map((s) => (
                <li key={`${s.order}-${s.stopName}`}>
                  {stopDisplayLabel(s)}{" "}
                  <span className="text-xs">
                    ({s.kind === "start" ? "start" : s.kind === "end" ? "end" : "pickup/drop"})
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <RouteMapBody key={route._id || route.routeName} route={route} />
        )}
      </DialogContent>
    </Dialog>
  )
}
