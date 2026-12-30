import { GoogleMap, Marker, Polyline } from "@react-google-maps/api"
import { MapPinned } from "lucide-react"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { routePanelClass } from "./routeFormStyles"

export function RouteMapPanel({ showInteractiveMap, mapsEnvKeyPresent, stops, mapPickStopIndex, setMapPickStopIndex,
  mapZoom, onMapLoad, onMapUnmount, onMapClick, mapRoutePath, mapPolylineOptions, stopToMapPosition, center }) {
  return <section id="route-map" className={`${routePanelClass} scroll-mt-6 overflow-hidden`}>
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 px-4 py-3">
      <div className="flex items-center gap-2"><MapPinned className="h-4 w-4 text-primary" /><h2 className="text-sm font-semibold">Route map</h2></div>
      {showInteractiveMap && mapsEnvKeyPresent ? <div className="flex w-full items-center gap-2 sm:w-auto"><Label htmlFor="map-stop" className="shrink-0 text-xs text-muted-foreground">Pick on map</Label><Select value={mapPickStopIndex === null ? "none" : String(mapPickStopIndex)}
        onValueChange={(v) => setMapPickStopIndex(v === "none" ? null : Number.parseInt(v, 10))}>
        <SelectTrigger id="map-stop" className="h-11 w-full rounded-xl sm:w-48"><SelectValue placeholder="Choose stop" /></SelectTrigger>
        <SelectContent><SelectItem value="none">— Off —</SelectItem>{stops.map((_, i) => <SelectItem key={i} value={String(i)}>{`Stop ${i + 1}${i === 0 ? " · Start" : i === stops.length - 1 ? " · End" : ""}`}</SelectItem>)}</SelectContent>
      </Select></div> : null}
    </div>
    {showInteractiveMap && mapsEnvKeyPresent ? <div className="p-2">
      <div className="overflow-hidden rounded-lg border border-border"><GoogleMap mapContainerClassName="h-56 w-full sm:h-60" center={center} zoom={mapZoom} onLoad={onMapLoad} onUnmount={onMapUnmount} onClick={onMapClick} options={{ streetViewControl: false, mapTypeControl: true }}>
        {mapRoutePath.length >= 2 && <Polyline path={mapRoutePath} options={mapPolylineOptions} />}
        {stops.map((stop, index) => { const position = stopToMapPosition(stop); return position ? <Marker key={`mk-${index}-${position.lat}-${position.lng}`} position={position} label={String(index + 1)} onClick={() => setMapPickStopIndex(index)} /> : null })}
      </GoogleMap></div>
      <p className="px-2 pt-2 text-xs text-muted-foreground">{mapPickStopIndex !== null ? `Stop #${mapPickStopIndex + 1} selected — click the map to set its location.` : "Choose a stop above, then click the map to set its location."}</p>
    </div> : <div className="flex min-h-32 flex-col items-center justify-center gap-2 bg-muted/20 px-4 py-6 text-center"><p className="text-sm font-semibold">Interactive map unavailable</p><p className="max-w-md text-xs leading-5 text-muted-foreground">Search locations or enter coordinates in the stop cards below.</p></div>}
  </section>
}
