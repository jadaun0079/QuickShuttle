import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { StopSearchGroupField } from "../StopSearchGroupField"

export function RouteStopFields({ stop, index, isStart, saving,
  stopGroups, updateStop, onPlaceResolved, PlacesInput, inputClass }) {
  const labelClass = "mb-1.5 block text-xs font-medium text-muted-foreground"
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[minmax(0,1fr)_100px] gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_160px]">
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <Label htmlFor={`stop-location-${stop.stopKey}`} className={labelClass}>Google Maps location</Label>
          <PlacesInput id={`stop-location-${stop.stopKey}`} rowIndex={index} stop={stop} readOnly={saving}
            onFieldChange={updateStop} onPlaceResolved={onPlaceResolved} />
        </div>
        <div className="min-w-0">
          <Label htmlFor={`stop-name-${stop.stopKey}`} className={labelClass}>Display stop name *</Label>
          <Input id={`stop-name-${stop.stopKey}`} type="text" value={stop.displayStopName ?? ""}
            onChange={(e) => updateStop(index, "displayStopName", e.target.value)} placeholder="e.g. Sushant Lok Phase 1"
            disabled={saving} className={inputClass} required />
        </div>
        <div className="min-w-0 sm:col-span-2 sm:max-w-56 lg:col-span-1 lg:max-w-none">
          <Label htmlFor={`stop-city-${stop.stopKey}`} className={labelClass}>City</Label>
          <Input id={`stop-city-${stop.stopKey}`} type="text" value={stop.city ?? ""}
            onChange={(e) => updateStop(index, "city", e.target.value)} placeholder="Auto-filled"
            disabled={saving} className={inputClass} required />
        </div>
      </div>
      <div className="grid grid-cols-2 items-start gap-3 md:grid-cols-4 xl:grid-cols-[minmax(180px,1fr)_132px_132px_100px_100px]">
        <div className="col-span-2 min-w-0 md:col-span-4 xl:col-span-1">
          <StopSearchGroupField stop={stop} model={stopGroups} disabled={saving}
            onChange={(value) => updateStop(index, "stopGroupId", value)} />
        </div>
        <div className="min-w-0">
          <Label htmlFor={`stop-lat-${stop.stopKey}`} className={labelClass}>Latitude</Label>
          <Input id={`stop-lat-${stop.stopKey}`} type="number" step="any" className={inputClass} value={stop.lat}
            onChange={(e) => updateStop(index, "lat", e.target.value === "" ? "" : e.target.value)} required />
        </div>
        <div className="min-w-0">
          <Label htmlFor={`stop-lng-${stop.stopKey}`} className={labelClass}>Longitude</Label>
          <Input id={`stop-lng-${stop.stopKey}`} type="number" step="any" className={inputClass} value={stop.lng}
            onChange={(e) => updateStop(index, "lng", e.target.value === "" ? "" : e.target.value)} required />
        </div>
        <div className="min-w-0">
          <Label htmlFor={`stop-distance-${stop.stopKey}`} className={labelClass} title="Distance from previous stop">Distance (km)</Label>
          <Input id={`stop-distance-${stop.stopKey}`} type="number" step="any"
            value={stop.distance_from_prev === "" || stop.distance_from_prev == null ? "" : stop.distance_from_prev}
            readOnly className={`${inputClass} bg-muted/60 text-muted-foreground`} placeholder="—" />
        </div>
        <div className="min-w-0">
          <Label htmlFor={`stop-time-${stop.stopKey}`} className={labelClass} title="Time from previous stop">Time (min)</Label>
          <Input id={`stop-time-${stop.stopKey}`} type="number" step="1" min={0}
            value={stop.time_from_prev_mins === "" || stop.time_from_prev_mins == null ? "" : stop.time_from_prev_mins}
            onChange={(e) => {
              const v = e.target.value
              if (isStart) return
              updateStop(index, "time_from_prev_mins", v === "" ? "" : Math.max(0, Math.round(Number(v))))
            }} readOnly={isStart} className={`${inputClass} ${isStart ? "bg-muted/60 text-muted-foreground" : ""}`}
            placeholder={isStart ? "0" : "e.g. 30"} />
        </div>
      </div>
    </div>
  )
}
