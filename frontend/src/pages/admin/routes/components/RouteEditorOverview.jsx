import { ArrowDown, Flag, MapPin, Route } from "lucide-react"
import { routePanelClass } from "./routeFormStyles"

export function RouteEditorOverview({ stops, fareFromStart, commutePlansEnabled }) {
  const start = stops[0], end = stops.at(-1)
  return <aside aria-label="Route overview" className="hidden min-w-0 self-start xl:sticky xl:top-6 xl:block">
    <div className={`${routePanelClass} overflow-hidden`}>
      <div className="border-b border-border bg-secondary/25 p-5">
        <div className="mb-4 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-primary"><Route className="h-4 w-4" />Journey overview</div>
        <p className="text-4xl font-bold tracking-tight tabular-nums">{String(stops.length).padStart(2, "0")}<span className="ml-2 text-sm font-medium tracking-normal text-muted-foreground">route stops</span></p>
      </div>
      <div className="space-y-4 p-5">
        <div className="flex items-start gap-3"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Start · Stop 1</p><p className="mt-1 break-words text-sm font-semibold">{start?.displayStopName || "Choose your start"}</p>{start?.city ? <p className="mt-1 text-xs text-muted-foreground">{start.city}</p> : null}</div></div>
        <div className="ml-0.5 flex items-center gap-3 text-muted-foreground"><ArrowDown className="h-3 w-3" /><span className="text-xs">{Math.max(0, stops.length - 2)} intermediate stops</span></div>
        <div className="flex items-start gap-3"><Flag className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">End · Stop {stops.length}</p><p className="mt-1 break-words text-sm font-semibold">{end?.displayStopName || "Choose your destination"}</p>{end?.city ? <p className="mt-1 text-xs text-muted-foreground">{end.city}</p> : null}</div></div>
      </div>
      <div className="space-y-2 border-t border-border p-5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Fare setup</p>
        <p className="text-sm font-medium">{commutePlansEnabled ? "Exact commute-plan fares" : fareFromStart ? "From route start" : "From previous stop"}</p>
        <p className="text-xs leading-5 text-muted-foreground">Stop order defines the journey. Start always begins at ₹0, 0 km and 0 min.</p>
      </div>
    </div>
    <a href="#route-stops" className="mt-3 flex min-h-11 items-center justify-center gap-2 rounded-xl text-xs font-semibold text-primary hover:bg-secondary/30">Back to stop workspace<ArrowDown className="h-3.5 w-3.5 rotate-180" /></a>
  </aside>
}
