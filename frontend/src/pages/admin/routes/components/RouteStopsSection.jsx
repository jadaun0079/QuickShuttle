import { useMemo } from "react"
import { Clock3, ListFilter, Navigation, Plus, Search, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { RouteStopCard } from "./RouteStopCard"
import { RouteStopOrderControls } from "./RouteStopOrderControls"
import { ExistingStopsPicker } from "./ExistingStopsPicker"
import { routeActionClass, routeInputClass } from "./routeFormStyles"

export function RouteStopsSection({ stops, saving,
  savedStopsOpen, setSavedStopsOpen, stopGroups, reorderStops, addIntermediate, addSavedStops,
  applyGoogleRoute, fetchTravelTimesFromMap, autoSnapBusy, updateStop,
  onPlaceResolved, removeIntermediate, useSavedStop, PlacesInput, query, setQuery, scope, setScope, clearFilters }) {
  const visible = useMemo(() => stops.map((stop, index) => {
    const matchesQuery = `${index + 1} ${stop.displayStopName || ""} ${stop.stopName || ""} ${stop.city || ""}`.toLowerCase().includes(query.trim().toLowerCase())
    const matchesScope = scope === "all" || (scope === "start" && index === 0) || (scope === "end" && index === stops.length - 1) || (scope === "middle" && index > 0 && index < stops.length - 1)
    return matchesQuery && matchesScope
  }), [stops, query, scope])
  const count = visible.filter(Boolean).length
  return <section id="route-stops" className="min-w-0 scroll-mt-4 space-y-3">
    <div className="flex flex-wrap gap-2">
      <Button type="button" className={`${routeActionClass} flex-auto sm:flex-none`} onClick={addIntermediate}><Plus className="h-4 w-4" />Add manual stop</Button>
      <Button type="button" variant="outline" className={`${routeActionClass} flex-auto bg-card sm:flex-none`}
        disabled={saving} aria-expanded={savedStopsOpen} onClick={() => setSavedStopsOpen((open) => !open)}><Plus className="h-4 w-4" />Add existing stops</Button>
      <Button type="button" variant="outline" className="h-11 flex-auto rounded-xl bg-card px-3 text-xs sm:ml-auto sm:flex-none" onClick={applyGoogleRoute} disabled={saving || autoSnapBusy || stops.length < 2}><Navigation className="h-3.5 w-3.5" />Recompute distances</Button>
      <Button type="button" variant="outline" className="h-11 flex-auto rounded-xl bg-card px-3 text-xs sm:flex-none" onClick={fetchTravelTimesFromMap} disabled={saving || autoSnapBusy || stops.length < 2}><Clock3 className="h-3.5 w-3.5" />Fetch travel times</Button>
    </div>
    {savedStopsOpen ? <ExistingStopsPicker model={stopGroups} multiple disabled={saving} label="Choose existing stops" onUse={addSavedStops} onCancel={() => setSavedStopsOpen(false)} /> : null}
    <RouteStopOrderControls count={stops.length} disabled={saving} onMove={reorderStops} />
    <div className="flex flex-wrap items-center gap-2" aria-label="Stop filters">
      <h2 className="mr-auto text-sm font-semibold">Route stops <span className="ml-1 text-xs font-normal text-muted-foreground">({count}/{stops.length})</span></h2>
      <div className="relative min-w-0 flex-1 basis-full sm:basis-auto sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" /><Input type="search" aria-label="Filter route stops" placeholder="Find stop, city or number" className={`${routeInputClass} bg-card pl-9`} value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault() }} /></div>
      <div className="flex min-w-0 items-center gap-2"><ListFilter className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /><select aria-label="Filter by stop type" value={scope} onChange={(event) => setScope(event.target.value)} className="h-11 w-32 min-w-0 rounded-xl border border-input bg-card px-2 text-xs font-medium"><option value="all">All stops</option><option value="start">Start only</option><option value="middle">Intermediate</option><option value="end">End only</option></select>{query || scope !== "all" ? <Button type="button" variant="ghost" size="icon" className="h-11 w-11 rounded-xl" onClick={clearFilters} aria-label="Clear stop filters"><X className="h-4 w-4" /></Button> : null}</div>
    </div>
    <p className="text-[11px] text-muted-foreground">Distance and time are from the previous stop. Fares are in Step 2.{autoSnapBusy ? " Updating distances from Google Maps…" : ""}</p>
    {!count ? <div className="rounded-xl border border-dashed border-border bg-card p-5 text-center"><p className="text-sm font-semibold">No matching stops</p><Button type="button" variant="outline" className="mt-3 h-11 rounded-xl text-xs" onClick={clearFilters}>Show all stops</Button></div> : null}
    <div className="space-y-3">
      {stops.map((stop, index) => <div key={stop.stopKey || `stop-${index}`} hidden={!visible[index]}>
        <RouteStopCard stop={stop} index={index} count={stops.length} saving={saving} stopGroups={stopGroups}
          updateStop={updateStop} onPlaceResolved={onPlaceResolved} onRemove={removeIntermediate} onUseSavedStop={useSavedStop} PlacesInput={PlacesInput} inputClass={routeInputClass} />
      </div>)}
    </div>
  </section>
}
