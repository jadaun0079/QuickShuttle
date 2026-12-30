import { useId, useMemo, useState } from "react"
import { IndianRupee } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { stopDisplayLabel } from "../routeUtils"
import { routeInputClass } from "./routeFormStyles"

const FARE_FIELDS = [
  { key: "oneWay", label: "One Side" },
  { key: "returnTrip", label: "Up & Down" },
  { key: "monthly", label: "Monthly" },
]

export function RouteStopPairFareEditor({ stops, rows, enabled, disabled, onFareChange }) {
  const id = useId()
  const [fromKey, setFromKey] = useState("")
  const [toKey, setToKey] = useState("")
  const boardingStops = stops.slice(0, -1)
  const fromStop = boardingStops.find((stop) => stop.stopKey === fromKey) || boardingStops[0]
  const fromIndex = stops.indexOf(fromStop)
  const dropStops = fromIndex >= 0 ? stops.slice(fromIndex + 1) : []
  const toStop = dropStops.find((stop) => stop.stopKey === toKey) || dropStops[0]
  const pair = useMemo(() => rows.find((row) => row.fromStopKey === fromStop?.stopKey && row.toStopKey === toStop?.stopKey),
    [rows, fromStop?.stopKey, toStop?.stopKey])

  return <section aria-label="Manual stop-to-stop fare" className="min-w-0 space-y-3 rounded-xl border border-primary/20 bg-secondary/10 p-3">
    <div>
      <h3 className="text-sm font-semibold">Manual stop-to-stop fare</h3>
      <p className="mt-1 text-xs text-muted-foreground">{enabled ? "Choose any boarding stop and a later drop stop, then enter their fares." : "Enable commute fares above to enter exact prices between any two stops."}</p>
    </div>
    <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor={`${id}-from`} className="text-xs">From stop</Label>
        <select id={`${id}-from`} className={routeInputClass} value={fromStop?.stopKey || ""}
          disabled={disabled || !boardingStops.length} onChange={(event) => setFromKey(event.target.value)}>
          {!boardingStops.length ? <option value="">Add route stops first</option> : null}
          {boardingStops.map((stop, index) => <option key={stop.stopKey} value={stop.stopKey}>{index + 1}. {stopDisplayLabel(stop)}</option>)}
        </select>
      </div>
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor={`${id}-to`} className="text-xs">To stop</Label>
        <select id={`${id}-to`} className={routeInputClass} value={toStop?.stopKey || ""}
          disabled={disabled || !dropStops.length} onChange={(event) => setToKey(event.target.value)}>
          {!dropStops.length ? <option value="">Choose a boarding stop first</option> : null}
          {dropStops.map((stop, index) => <option key={stop.stopKey} value={stop.stopKey}>{fromIndex + index + 2}. {stopDisplayLabel(stop)}</option>)}
        </select>
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-2 min-[360px]:grid-cols-3 sm:col-span-2 lg:col-span-1">
        {FARE_FIELDS.map(({ key, label }) => <div key={key} className="min-w-0 space-y-1.5">
          <Label htmlFor={`${id}-${key}`} className="text-xs">{label}</Label>
          <div className="relative">
            <IndianRupee className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input id={`${id}-${key}`} type="number" min="0" step="0.01" inputMode="decimal"
              className={`${routeInputClass} pl-7 pr-2 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`} value={pair?.[key] ?? ""}
              disabled={disabled || !enabled || !pair}
              onChange={(event) => onFareChange(pair.fromStopKey, pair.toStopKey, key, event.target.value)} />
          </div>
        </div>)}
      </div>
    </div>
    <p className="text-[11px] text-muted-foreground">Changes stay with the selected pair. Leave a plan blank if unavailable, then save the route.</p>
  </section>
}
