import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouteStopGroups } from "./useRouteStopGroups"
import { addSavedRouteStops, fillRouteStopFromSaved, moveRouteStop } from "./routeStopEditing"
import { useRidePlanAccess } from "../ridePlans/useRidePlanAccess"
import { useNavigate, useParams } from "react-router-dom"
import { useJsApiLoader } from "@react-google-maps/api"
import { adminApi } from "@/lib/api"
import { RouteFormView } from "./components/RouteFormView"
import { routeInputClass } from "./components/routeFormStyles"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { toast } from "react-hot-toast"
import {
  buildCommuteFareRows,
  createRouteStopKey,
  routeToEditorStops,
  serializeCommuteFareRows,
} from "./routeUtils"
import { getMapsJavaScriptKey, GOOGLE_MAPS_JS_LOADER_SHARED } from "./googleMapsEnv"
import { decodeGooglePolylinePath } from "./adminRouteMapPolyline"

const DEFAULT_MAP_CENTER = { lat: 28.6139, lng: 77.209 }
const ROUTE_EDITOR_POLYLINE_BASE_OPTIONS = {
  strokeOpacity: 0.95,
  strokeWeight: 5,
  clickable: false,
  geodesic: false,
  zIndex: 1,
}

const inputClass = routeInputClass

const isEnabledFlag = (value) =>
  value === true || value === 1 || String(value ?? "").trim().toLowerCase() === "true"

function stopToMapPosition(stop) {
  if (stop?.lat === "" || stop?.lat == null || stop?.lng === "" || stop?.lng == null) return null
  const lat = Number(stop.lat)
  const lng = Number(stop.lng)
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null
}

function extractCityFromGoogleMaps(addressComponents) {
  const components = Array.isArray(addressComponents) ? addressComponents : []
  const byType = (type) => components.find((item) => item.types?.includes(type))

  const cityLike =
    byType("locality") ||
    byType("postal_town") ||
    byType("administrative_area_level_3") ||
    byType("administrative_area_level_2") ||
    byType("sublocality_level_1") ||
    byType("administrative_area_level_1")

  return String(cityLike?.long_name || "").trim()
}

function emptyMidStop() {
  return {
    stopKey: createRouteStopKey(),
    stopName: "",
    displayStopName: "",
    city: "",
    lat: "",
    lng: "",
    distance_from_prev: "",
    time_from_prev_mins: "",
    price_from_prev: "",
    price_from_start: "",
  }
}

function defaultStops() {
  return [
    {
      ...emptyMidStop(),
      distance_from_prev: 0,
      time_from_prev_mins: 0,
      price_from_prev: 0,
      price_from_start: 0,
    },
    { ...emptyMidStop() },
  ]
}

function validateStopsForDirections(routeStops) {
  if (routeStops.length < 2) {
    toast.error("Add at least two stops (start and end) before snapping directions.")
    return false
  }
  for (let i = 0; i < routeStops.length; i += 1) {
    const stop = routeStops[i]
    if (!String(stop.stopName || "").trim()) {
      toast.error(`Stop ${i + 1}: enter a Google Maps location before snapping directions.`)
      return false
    }
    const position = stopToMapPosition(stop)
    if (!position) {
      toast.error(`Stop ${i + 1}: enter valid latitude and longitude.`)
      return false
    }
    const { lat, lng } = position
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      toast.error(`Stop ${i + 1}: latitude must be between -90 and 90, longitude between -180 and 180.`)
      return false
    }
  }
  for (let i = 1; i < routeStops.length; i += 1) {
    const previous = routeStops[i - 1]
    const current = routeStops[i]
    if (Number(previous.lat) === Number(current.lat) && Number(previous.lng) === Number(current.lng)) {
      toast.error(`Stops ${i} and ${i + 1} have identical coordinates. Move one of them.`)
      return false
    }
  }
  return true
}

/** Stop search via backend Places API — avoids the browser Places widget (which shows the Google error dialog when the Maps JS key is invalid). */
function StopPlacesSearchInput({ id, rowIndex, stop, readOnly, onFieldChange, onPlaceResolved }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState(stop.stopName || "")
  const [predictions, setPredictions] = useState([])
  const [loading, setLoading] = useState(false)
  const wrapRef = useRef(null)
  const debounceRef = useRef(null)

  useEffect(() => {
    setQuery(stop.stopName || "")
  }, [stop.stopName])

  useEffect(() => {
    const onDocDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener("mousedown", onDocDown)
    return () => document.removeEventListener("mousedown", onDocDown)
  }, [])

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [])

  const runSearch = async (text) => {
    const t = text.trim()
    if (t.length < 2) {
      setPredictions([])
      return
    }
    setLoading(true)
    try {
      const res = await adminApi.searchPlacesAutocomplete(t)
      if (res.success) setPredictions(res.predictions || [])
      else {
        setPredictions([])
        if (res.message) toast.error(res.message)
      }
    } catch (e) {
      setPredictions([])
      toast.error(e.message || "Place search failed. Is the backend running with GOOGLE_MAPS_PLACES_API_KEY?")
    } finally {
      setLoading(false)
    }
  }

  const onInputChange = (e) => {
    const v = e.target.value
    setQuery(v)
    onFieldChange(rowIndex, "stopName", v)
    setOpen(true)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => runSearch(v), 300)
  }

  const pickPrediction = async (p) => {
    setOpen(false)
    setQuery(p.description)
    onFieldChange(rowIndex, "stopName", p.description)
    try {
      const res = await adminApi.getPlaceDetails(p.place_id)
      if (!res.success || !res.result) return
      const r = res.result
      const loc = r.geometry?.location
      const lat = loc?.lat
      const lng = loc?.lng
      if (lat == null || lng == null) return
      onPlaceResolved(rowIndex, {
        stopName: r.formatted_address || r.name || p.description,
        city: extractCityFromGoogleMaps(r.address_components),
        lat,
        lng,
      })
    } catch (e) {
      toast.error(e.message || "Could not load place details")
    }
  }

  return (
    <div ref={wrapRef} className="relative">
      <Input
        id={id}
        type="text"
        autoComplete="off"
        value={query}
        onChange={onInputChange}
        onFocus={() => {
          setOpen(true)
          if (query.trim().length >= 2) runSearch(query)
        }}
        disabled={readOnly}
        placeholder="Search Google Maps address…"
        className={cn(inputClass)}
      />
      {open && (loading || predictions.length > 0) && (
        <ul
          className="absolute z-100060 mt-1 max-h-56 w-full overflow-auto rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg"
          role="listbox"
        >
          {loading && predictions.length === 0 && (
            <li className="px-3 py-2 text-sm text-muted-foreground">Searching…</li>
          )}
          {predictions.map((p) => (
            <li key={p.place_id} role="option">
              <button
                type="button"
                className="w-full rounded-lg px-3 py-3 text-left text-sm hover:bg-secondary/25"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pickPrediction(p)}
              >
                {p.description}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function RouteFormWithMaps({ apiKey }) {
  const { isLoaded, loadError } = useJsApiLoader({
    ...GOOGLE_MAPS_JS_LOADER_SHARED,
    googleMapsApiKey: apiKey,
  })
  const [mapsAuthRejected, setMapsAuthRejected] = useState(false)

  useEffect(() => {
    if (loadError) toast.error("Google Maps script failed to load. Check the browser API key.")
  }, [loadError])

  useEffect(() => {
    const prev = window.gm_authFailure
    window.gm_authFailure = () => {
      setMapsAuthRejected(true)
      toast.error(
        "Maps JavaScript API rejected this key (enable billing, Maps JavaScript API, and HTTP referrer for this origin). Interactive map disabled. Stop search uses the backend Places API.",
        { duration: 12000 }
      )
      if (typeof prev === "function") prev()
    }
    return () => {
      window.gm_authFailure = prev
    }
  }, [])

  const showInteractiveMap = Boolean(isLoaded && !loadError && !mapsAuthRejected)

  return (
    <RouteFormInner showInteractiveMap={showInteractiveMap} mapsEnvKeyPresent={Boolean(apiKey?.trim())} />
  )
}

export default function RouteForm() {
  const apiKey = getMapsJavaScriptKey()
  if (apiKey) {
    return <RouteFormWithMaps apiKey={apiKey} />
  }
  return <RouteFormInner showInteractiveMap={false} mapsEnvKeyPresent={false} />
}

function RouteFormInner({ showInteractiveMap, mapsEnvKeyPresent }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const isEdit = Boolean(id)

  const [routeName, setRouteName] = useState("")
  const [stops, setStops] = useState(defaultStops)
  const [fareFromStart, setFareFromStart] = useState(false)
  const [commutePlansEnabled, setCommutePlansEnabled] = useState(false)
  const [ridePlanEligible, setRidePlanEligible] = useState(false)
  const ridePlanAccess = useRidePlanAccess()
  const stopGroups = useRouteStopGroups()
  const [savedStopsOpen, setSavedStopsOpen] = useState(false)
  const [ridePlanDetails, setRidePlanDetails] = useState({ ridePlanCityId: "", ridePlanCategory: "", ridePlanFareTax: { configured: false, inclusive: true } })
  const [commuteFaresByPair, setCommuteFaresByPair] = useState([])
  const [polylineData, setPolylineData] = useState("")
  const [loading, setLoading] = useState(isEdit)
  const [saving, setSaving] = useState(false)
  const [mapPickStopIndex, setMapPickStopIndex] = useState(null)
  const [autoSnapBusy, setAutoSnapBusy] = useState(false)
  const stopsRef = useRef(stops)
  const mapRef = useRef(null)
  const mapStopPositionsRef = useRef([])

  useEffect(() => {
    stopsRef.current = stops
  }, [stops])

  useEffect(() => {
    if (!isEdit) return
    let cancelled = false
      ; (async () => {
        try {
          const res = await adminApi.getRouteById(id)
          if (cancelled) return
          if (!res.success || !res.data) {
            toast.error(res.message || "Route not found")
            navigate("/dashboard/routes")
            return
          }
          const r = res.data
          const editorStops = routeToEditorStops(r)
          setRouteName(r.routeName || "")
          setStops(editorStops)
          setFareFromStart(isEnabledFlag(r.fareFromStart))
          setCommutePlansEnabled(isEnabledFlag(r.commutePlansEnabled))
          setRidePlanEligible(r.ridePlanEligible === true)
          setRidePlanDetails({ ridePlanCityId: r.ridePlanCityId || "", ridePlanCategory: r.ridePlanCategory || "", ridePlanFareTax: r.ridePlanFareTax || { configured: false, inclusive: true } })
          setCommuteFaresByPair(buildCommuteFareRows(editorStops, r.commuteFaresByPair))
          setPolylineData(r.polylineData || "")
        } catch (e) {
          toast.error(e.message || "Failed to load route")
          navigate("/dashboard/routes")
        } finally {
          if (!cancelled) setLoading(false)
        }
      })()
    return () => {
      cancelled = true
    };
  }, [id, isEdit, navigate])

  useEffect(() => {
    setCommuteFaresByPair((current) => buildCommuteFareRows(stops, current))
  }, [stops])

  const updateStop = useCallback((index, field, value) => {
    setStops((prev) => {
      const next = [...prev]
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  }, [])

  const updateCommuteFare = useCallback((fromStopKey, toStopKey, fareKey, value) => {
    setCommuteFaresByPair((current) => current.map((row) =>
      row.fromStopKey === fromStopKey && row.toStopKey === toStopKey
        ? { ...row, [fareKey]: value }
        : row
    ))
  }, [])

  const copyFirstStopFareToAll = useCallback(() => {
    const fareKey = fareFromStart ? "price_from_start" : "price_from_prev"
    const firstFare = String(stops[1]?.[fareKey] ?? "").trim()
    if (firstFare === "" || !Number.isFinite(Number(firstFare))) {
      toast.error("Enter the first fare after Start, then copy it to all stops.")
      return
    }

    setStops((current) => current.map((stop, index) => ({
      ...stop,
      [fareKey]: index === 0 ? 0 : firstFare,
    })))
    toast.success(`₹${firstFare} copied to all ${fareFromStart ? "route-start" : "previous-stop"} fares.`)
  }, [fareFromStart, stops])

  const copyFirstCommuteFaresToAll = useCallback(() => {
    const firstRow = commuteFaresByPair[0]
    if (!firstRow) {
      toast.error("Add valid stops before copying commute fares.")
      return
    }

    const copiedFares = {
      oneWay: firstRow.oneWay ?? "",
      returnTrip: firstRow.returnTrip ?? "",
      monthly: firstRow.monthly ?? "",
    }
    if (Object.values(copiedFares).every((value) => String(value).trim() === "")) {
      toast.error("Enter fares in the first commute pair, then copy them to all pairs.")
      return
    }

    setCommuteFaresByPair((current) => current.map((row) => ({ ...row, ...copiedFares })))
    toast.success("First commute pair fares copied to all stop pairs.")
  }, [commuteFaresByPair])

  const onPlaceResolved = useCallback((index, place) => {
    setStops((prev) => {
      const next = [...prev]
      next[index] = {
        ...next[index],
        stopName: place.stopName,
        city: place.city || "",
        lat: place.lat,
        lng: place.lng,
      }
      return next
    })
  }, [])

  const addIntermediate = () => {
    setStops((prev) => {
      if (prev.length < 2) return prev
      const next = [...prev]
      const end = next.pop()
      next.push(emptyMidStop())
      next.push(end)
      return next
    })
  }

  const removeIntermediate = useCallback((index) => {
    setStops((current) => index <= 0 || index >= current.length - 1
      ? current : current.filter((_, i) => i !== index))
  }, [])

  const reorderStops = useCallback((fromPosition, toPosition) => {
    const next = moveRouteStop(stops, fromPosition, toPosition)
    if (next === stops) return
    const selectedKey = stops[mapPickStopIndex]?.stopKey
    setStops(next)
    if (selectedKey) setMapPickStopIndex(next.findIndex((stop) => stop.stopKey === selectedKey))
    toast.success(`Stop ${Number(fromPosition)} moved to position ${Number(toPosition)}.`)
  }, [stops, mapPickStopIndex])

  const useSavedStop = useCallback((index, saved) => {
    setStops((current) => current.map((stop, position) => {
      if (position === index) return { ...fillRouteStopFromSaved(stop, saved), distance_from_prev: index === 0 ? 0 : "" }
      if (position === index + 1) return { ...stop, distance_from_prev: "" }
      return stop
    }))
    toast.success("Saved stop details loaded. Time and fare remain editable for this route.")
  }, [])

  const addSavedStops = useCallback((selected) => {
    if (!selected.length) return
    setStops((current) => addSavedRouteStops(current, selected))
    setSavedStopsOpen(false)
    setMapPickStopIndex(null)
    toast.success(`${selected.length} saved stop${selected.length === 1 ? "" : "s"} added.`)
  }, [])

  const applyDirectionsResult = useCallback((route, legMetrics, polylineFromApi, { applyDistances = true, applyTimes = false } = {}) => {
    let encoded = String(polylineFromApi || "").trim()
    if (!encoded) {
      const poly = route?.overview_polyline
      if (typeof poly === "string") encoded = poly
      else if (poly?.points) encoded = poly.points
      else if (window.google?.maps?.geometry?.encoding && route?.overview_path) {
        try {
          encoded = window.google.maps.geometry.encoding.encodePath(route.overview_path)
        } catch {
          encoded = ""
        }
      }
    }
    if (applyDistances || encoded) {
      setPolylineData(encoded)
    }

    if (!Array.isArray(legMetrics) || legMetrics.length < 2) {
      return false
    }

    setStops((prev) => {
      const next = prev.map((row) => ({ ...row }))
      if (applyDistances) {
        next[0].distance_from_prev = 0
      }
      if (applyTimes) {
        next[0].time_from_prev_mins = 0
      }
      for (let i = 1; i < next.length && i < legMetrics.length; i += 1) {
        const m = legMetrics[i]
        if (applyDistances) {
          next[i].distance_from_prev = Math.max(0, Number(m?.distanceKm) || 0)
        }
        if (applyTimes) {
          next[i].time_from_prev_mins = Math.max(0, Math.round(Number(m?.durationMin) || 0))
        }
      }
      return next
    })
    return true
  }, [])

  const applyGoogleRoute = useCallback(async ({ silent = false, routeStops, applyDistances = true, applyTimes = false } = {}) => {
    const currentStops = Array.isArray(routeStops) ? routeStops : stopsRef.current
    if (!validateStopsForDirections(currentStops)) return false
    const pts = currentStops.map((stop) => ({ lat: Number(stop.lat), lng: Number(stop.lng) }))
    const origin = pts[0]
    const destination = pts[pts.length - 1]
    const waypoints = pts.slice(1, -1)
    if (!silent) setAutoSnapBusy(true)

    try {
      try {
        const res = await adminApi.getDirectionsRoute({ origin, destination, waypoints })
        if (res.success && Array.isArray(res.legMetrics) && res.legMetrics.length >= 2) {
          if (applyTimes) {
            const hasDuration = res.legMetrics.slice(1).some((m) => Number(m?.durationMin) > 0)
            if (!hasDuration) {
              if (!silent) {
                toast.error(
                  "Travel times missing from map response. Restart the backend so duration is included, then try again."
                )
              }
              return false
            }
          }
          applyDirectionsResult(res.route, res.legMetrics, res.polylineData, {
            applyDistances,
            applyTimes,
          })
          if (!silent) {
            if (applyTimes && applyDistances) {
              toast.success("Distances and travel times updated from Google Maps.")
            } else if (applyTimes) {
              toast.success("Travel times filled from Google Maps for each previous stop.")
            } else {
              toast.success("Distance updated from map. Enter times manually or use Fetch travel times.")
            }
          }
          return true
        }
        if (!silent) {
          toast.error(
            res.message ||
              "Shortest-route request failed. Enable Routes API + Directions API on your Google key and restart the backend."
          )
        }
      } catch (err) {
        if (!silent) {
          toast.error(
            err.message ||
              "Backend directions failed. Set GOOGLE_MAPS_DIRECTIONS_API_KEY and enable Routes API on the same key."
          )
        }
      }

      if (!silent) {
        toast.error(
          "Map routing uses backend shortest-route only. Fix GOOGLE_MAPS_DIRECTIONS_API_KEY and enable Routes API in Google Cloud."
        )
      }
      return false
    } finally {
      if (!silent) setAutoSnapBusy(false)
    }
  }, [applyDirectionsResult])

  const fetchTravelTimesFromMap = useCallback(() => {
    applyGoogleRoute({ applyDistances: false, applyTimes: true })
  }, [applyGoogleRoute])
  const directionsSignature = useMemo(
    () =>
      stops
        .map((stop) => {
          const position = stopToMapPosition(stop)
          return `${String(stop.stopName || "").trim()}|${position ? position.lat.toFixed(6) : "NaN"}|${position ? position.lng.toFixed(6) : "NaN"}`
        })
        .join("||"),
    [stops]
  )

  useEffect(() => {
    const currentStops = stopsRef.current
    if (!currentStops.length || saving) return
    const ready =
      currentStops.length >= 2 &&
      currentStops.every((stop) => {
        return (
          String(stop.stopName || "").trim().length > 0 &&
          Boolean(stopToMapPosition(stop))
        )
      })
    if (!ready) return

    const timer = setTimeout(async () => {
      setAutoSnapBusy(true)
      try {
        await applyGoogleRoute({ silent: true, routeStops: currentStops })
      } finally {
        setAutoSnapBusy(false)
      }
    }, 700)
    return () => clearTimeout(timer)
  }, [directionsSignature, saving, applyGoogleRoute])

  const mapStopPositions = useMemo(
    () => stops.map(stopToMapPosition).filter(Boolean),
    [stops]
  )
  mapStopPositionsRef.current = mapStopPositions

  const mapCoordinatesSignature = useMemo(
    () => mapStopPositions.map(({ lat, lng }) => `${lat.toFixed(6)},${lng.toFixed(6)}`).join("|"),
    [mapStopPositions]
  )
  const decodedRoutePath = useMemo(() => decodeGooglePolylinePath(polylineData), [polylineData])
  const mapRoutePath = decodedRoutePath.length >= 2 ? decodedRoutePath : mapStopPositions
  const mapPolylineOptions = useMemo(() => ({
    ...ROUTE_EDITOR_POLYLINE_BASE_OPTIONS,
    strokeColor: window.getComputedStyle(document.documentElement).getPropertyValue("--shuttle-mid").trim(),
  }), [])

  const fitMapToStops = useCallback((map) => {
    const positions = mapStopPositionsRef.current
    if (!map || !window.google?.maps || positions.length === 0) return
    if (positions.length === 1) {
      map.panTo(positions[0])
      map.setZoom(14)
      return
    }

    const bounds = new window.google.maps.LatLngBounds()
    positions.forEach((position) => bounds.extend(position))
    map.fitBounds(bounds, 48)
  }, [])

  const onMapLoad = useCallback((map) => {
    mapRef.current = map
    fitMapToStops(map)
  }, [fitMapToStops])

  const onMapUnmount = useCallback(() => {
    mapRef.current = null
  }, [])

  useEffect(() => {
    fitMapToStops(mapRef.current)
  }, [mapCoordinatesSignature, fitMapToStops])

  const mapZoom = useMemo(() => {
    return mapStopPositions.length > 0 ? 12 : 11
  }, [mapStopPositions.length])

  const onMapClick = useCallback(
    (e) => {
      if (mapPickStopIndex === null) {
        toast.error("Choose a stop in the dropdown below, then click the map.")
        return
      }
      const lat = e.latLng.lat()
      const lng = e.latLng.lng()
      if (!window.google?.maps) return
      const geocoder = new window.google.maps.Geocoder()
      geocoder.geocode({ location: { lat, lng } }, (results, status) => {
        if (status === "OK" && results?.[0]) {
          onPlaceResolved(mapPickStopIndex, {
            stopName: results[0].formatted_address,
            city: extractCityFromGoogleMaps(results[0].address_components),
            lat,
            lng,
          })
          toast.success("Location set from map")
        } else {
          updateStop(mapPickStopIndex, "lat", lat)
          updateStop(mapPickStopIndex, "lng", lng)
          toast.success("Coordinates updated (address lookup failed)")
        }
      })
    },
    [mapPickStopIndex, onPlaceResolved, updateStop]
  )

  const validate = () => {
    if (!routeName.trim()) {
      toast.error("Route name is required.")
      return false
    }
    if (stops.length < 2) {
      toast.error("At least start and end stops are required.")
      return false
    }
    if (
      Number(stops[0].price_from_prev || 0) !== 0 ||
      Number(stops[0].price_from_start || 0) !== 0
    ) {
      toast.error("Start stop fares must be ₹0.")
      return false
    }
    const activeFareKey = fareFromStart ? "price_from_start" : "price_from_prev"
    for (let i = 0; i < stops.length; i++) {
      const s = stops[i]
      if (!s.stopName?.trim()) {
        toast.error(`Stop ${i + 1}: Google Maps location is required.`)
        return false
      }
      if (!String(s.displayStopName || "").trim()) {
        toast.error(`Stop ${i + 1}: display stop name is required.`)
        return false
      }
      if (!String(s.city || "").trim()) {
        toast.error(`Stop ${i + 1}: city is required.`)
        return false
      }
      if (!stopToMapPosition(s)) {
        toast.error(`Stop ${i + 1}: valid coordinates are required.`)
        return false
      }
      if (i > 0) {
        const t = s.time_from_prev_mins
        if (t === "" || t == null || Number.isNaN(Number(t))) {
          toast.error(`Stop ${i + 1}: enter time from previous stop (minutes).`)
          return false
        }
        if (Number(t) < 0) {
          toast.error(`Stop ${i + 1}: time cannot be negative.`)
          return false
        }
        if (!commutePlansEnabled) {
          const p = s[activeFareKey]
          if (p === "" || p == null || Number.isNaN(Number(p)) || Number(p) < 0) {
            toast.error(
              `Stop ${i + 1}: enter valid fare ${fareFromStart ? "from route start" : "from previous stop"} (₹).`
            )
            return false
          }
          if (fareFromStart && Number(p) < Number(stops[i - 1]?.price_from_start || 0)) {
            toast.error(`Stop ${i + 1}: fare from route start cannot be lower than the previous stop.`)
            return false
          }
        }
      }
    }
    return true
  }

  const onSubmit = async (e) => {
    e.preventDefault()
    if (!validate()) return
    const payload = {
      routeName: routeName.trim(),
      stops: stops.map((s) => ({
        stopKey: String(s.stopKey || "").trim(),
        stopGroupId: String(s.stopGroupId || "").trim(),
        stopName: s.stopName.trim(),
        displayStopName: String(s.displayStopName || "").trim(),
        city: String(s.city || "").trim(),
        lat: Number(s.lat),
        lng: Number(s.lng),
        distance_from_prev:
          s.distance_from_prev === "" || s.distance_from_prev == null
            ? 0
            : Number(s.distance_from_prev) || 0,
        time_from_prev_mins:
          s.time_from_prev_mins === "" || s.time_from_prev_mins == null
            ? 0
            : Math.max(0, Math.round(Number(s.time_from_prev_mins) || 0)),
        price_from_prev:
          s.price_from_prev === "" || s.price_from_prev == null
            ? 0
            : Math.max(0, Number(s.price_from_prev) || 0),
        price_from_start:
          s.price_from_start === "" || s.price_from_start == null
            ? 0
            : Math.max(0, Number(s.price_from_start) || 0),
      })),
      polylineData: polylineData || "",
      isActive: true,
      fareFromStart,
      commutePlansEnabled,
      ...(ridePlanAccess.can("ride_catalogue_edit") ? { ridePlanEligible, ...ridePlanDetails } : {}),
      commuteFaresByPair: serializeCommuteFareRows(commuteFaresByPair),
    }
    try {
      setSaving(true)
      await applyGoogleRoute({ silent: true })
      if (isEdit) {
        await adminApi.updateRoute(id, payload)
        toast.success("Route updated")
      } else {
        await adminApi.createRoute(payload)
        toast.success("Route created")
      }
      navigate("/dashboard/routes")
    } catch (err) {
      toast.error(err.message || "Save failed")
    } finally {
      setSaving(false)
    }
  }

  return <RouteFormView loading={loading} isEdit={isEdit} onBack={() => navigate("/dashboard/routes")}
    onSubmit={onSubmit} routeName={routeName} setRouteName={setRouteName} stops={stops} saving={saving}
    fareFromStart={fareFromStart} commutePlansEnabled={commutePlansEnabled} ridePlanEligible={ridePlanEligible}
    setRidePlanEligible={setRidePlanEligible} ridePlanDetails={ridePlanDetails} setRidePlanDetails={setRidePlanDetails}
    commuteFaresByPair={commuteFaresByPair} setCommutePlansEnabled={setCommutePlansEnabled} updateCommuteFare={updateCommuteFare}
    copyFirstCommuteFaresToAll={copyFirstCommuteFaresToAll} setCommuteFaresByPair={setCommuteFaresByPair}
    polylineData={polylineData} setPolylineData={setPolylineData}
    stopProps={{ setFareFromStart, savedStopsOpen, setSavedStopsOpen, stopGroups, reorderStops, addIntermediate, addSavedStops,
      copyFirstStopFareToAll, applyGoogleRoute, fetchTravelTimesFromMap, autoSnapBusy, updateStop, onPlaceResolved,
      removeIntermediate, useSavedStop, PlacesInput: StopPlacesSearchInput }}
    mapProps={{ showInteractiveMap, mapsEnvKeyPresent, mapPickStopIndex, setMapPickStopIndex, mapZoom,
      onMapLoad, onMapUnmount, onMapClick, mapRoutePath, mapPolylineOptions, stopToMapPosition, center: DEFAULT_MAP_CENTER }} />
}
