import { Copy, IndianRupee } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { stopDisplayLabel } from "../routeUtils"
import { routeInputClass, routePanelClass } from "./routeFormStyles"

const sanitizeFareDigits = (raw) => String(raw ?? "").replace(/\D/g, "")

export function RouteFaresSection({ stops, saving, fareFromStart, setFareFromStart,
  commutePlansEnabled, updateStop, copyFirstStopFareToAll }) {
  return <section className={`${routePanelClass} p-4`}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><IndianRupee className="h-4 w-4 text-primary" />Route fares</h2>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-h-11 items-center gap-3">
          <Label htmlFor="fare-from-start" className="text-xs font-medium">{fareFromStart ? "From route start" : "From previous stop"}</Label>
          <Switch id="fare-from-start" checked={fareFromStart} disabled={saving} onCheckedChange={setFareFromStart} aria-label="Toggle fare calculation from route start" />
        </div>
        <Button type="button" variant="outline" className="h-11 rounded-xl px-3 text-xs" onClick={copyFirstStopFareToAll} disabled={saving || commutePlansEnabled || stops.length < 2}>
          <Copy className="h-3.5 w-3.5" />Copy first fare to all
        </Button>
      </div>
    </div>
    <p className="mb-3 mt-2 text-xs text-muted-foreground">{commutePlansEnabled ? "Stop fares are disabled while exact commute-plan fares are enabled." : fareFromStart ? "Total fare from Start to each stop. Start fare is always ₹0." : "Fare from the previous stop to each stop. Start fare is always ₹0."}</p>
    <div className="grid gap-x-5 sm:grid-cols-2 xl:grid-cols-3">
      {stops.map((stop, index) => {
        const isStart = index === 0
        return <div key={stop.stopKey || `fare-${index}`} className="flex min-w-0 items-center gap-3 border-t border-border/70 py-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-secondary/30 text-xs font-semibold tabular-nums">{index + 1}</span>
          <Label htmlFor={`stop-fare-${stop.stopKey}`} className="min-w-0 flex-1 break-words text-xs font-medium">
            {isStart ? stopDisplayLabel(stop) : `${stopDisplayLabel(stops[fareFromStart ? 0 : index - 1])} → ${stopDisplayLabel(stop)}`}{isStart ? <span className="ml-1 text-muted-foreground">(Start)</span> : null}
          </Label>
          <div className="relative w-28 shrink-0">
            <IndianRupee className="pointer-events-none absolute left-3 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
            <Input id={`stop-fare-${stop.stopKey}`} aria-label={`Fare for stop ${index + 1}`} type="text" inputMode="numeric" autoComplete="off"
              value={stop[fareFromStart ? "price_from_start" : "price_from_prev"] === "" || stop[fareFromStart ? "price_from_start" : "price_from_prev"] == null
                ? "" : String(stop[fareFromStart ? "price_from_start" : "price_from_prev"])}
              onChange={(e) => {
                if (isStart) return
                const cleaned = sanitizeFareDigits(e.target.value)
                updateStop(index, fareFromStart ? "price_from_start" : "price_from_prev", cleaned === "" ? "" : cleaned)
              }}
              disabled={isStart || commutePlansEnabled} className={`${routeInputClass} pl-7 ${isStart || commutePlansEnabled ? "bg-muted/60 opacity-70" : ""}`} placeholder={isStart ? "0" : ""} />
          </div>
        </div>
      })}
    </div>
  </section>
}
