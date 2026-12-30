import { useCallback, useEffect, useMemo, useState } from "react"
import { ChevronDown, Copy, IndianRupee } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { CommuteZoneFareAutofill } from "./CommuteZoneFareAutofill"
import { RouteStopPairFareEditor } from "./components/RouteStopPairFareEditor"
import { stopDisplayLabel } from "./routeUtils"

const FARE_FIELDS = [
  { key: "oneWay", label: "One Side" },
  { key: "returnTrip", label: "Up & Down" },
  { key: "monthly", label: "Monthly" },
]

export function CommuteFareMatrix({
  enabled,
  stops,
  rows,
  disabled,
  onEnabledChange,
  onFareChange,
  onCopyFirstToAll,
  onZoneFaresApply,
}) {
  // Collapsed by default so long routes (30–40 stops) stay usable.
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    if (!enabled) setExpanded(false)
  }, [enabled])

  const stopByKey = useMemo(
    () => new Map(stops.map((stop) => [String(stop.stopKey || ""), stop])),
    [stops]
  )
  const groups = useMemo(() => {
    const grouped = new Map()
    rows.forEach((row) => {
      if (!grouped.has(row.fromStopKey)) grouped.set(row.fromStopKey, [])
      grouped.get(row.fromStopKey).push(row)
    })
    return [...grouped.entries()]
  }, [rows])

  const fullRouteOneWay = useMemo(() => {
    if (!enabled || stops.length < 2) return null
    const fromKey = String(stops[0]?.stopKey || "").trim()
    const toKey = String(stops[stops.length - 1]?.stopKey || "").trim()
    const pair = rows.find(
      (row) => row.fromStopKey === fromKey && row.toStopKey === toKey
    )
    const amount = Number(pair?.oneWay)
    return Number.isFinite(amount) && amount > 0 ? amount : null
  }, [enabled, rows, stops])

  const updateFare = useCallback((fromStopKey, toStopKey, fareKey, value) => {
    onFareChange(fromStopKey, toStopKey, fareKey, value)
  }, [onFareChange])

  return (
    <Card className="min-w-0 gap-3 rounded-2xl border-border/80 bg-card py-4 shadow-sm">
      <CardHeader className="px-4 pb-1">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <CardTitle className="text-base">Stop-to-stop fares · Commute / office plans</CardTitle>
            <CardDescription>
              Set One Side, Up &amp; Down and Monthly fares for each stop pair.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {enabled && fullRouteOneWay != null && (
              <span className="rounded-md border border-border bg-muted/40 px-2.5 py-1 text-xs font-semibold tabular-nums">
                Total (Start→End One Side): ₹{Math.round(fullRouteOneWay).toLocaleString("en-IN")}
              </span>
            )}
            <div className="flex items-center gap-2">
              <Label htmlFor="commute-plans-enabled" className="text-sm font-medium">
                Enable commute fares
              </Label>
              <Switch
                id="commute-plans-enabled"
                checked={enabled}
                disabled={disabled}
                onCheckedChange={onEnabledChange}
              />
            </div>
            {enabled && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => setExpanded((value) => !value)}
                aria-expanded={expanded}
              >
                <ChevronDown className={cn("h-4 w-4 transition-transform", expanded && "rotate-180")} />
                {expanded ? "Collapse matrix" : `Expand matrix (${rows.length} pairs)`}
              </Button>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="px-4 pt-0">
        <RouteStopPairFareEditor stops={stops} rows={rows} enabled={enabled} disabled={disabled} onFareChange={updateFare} />
      </CardContent>

      {enabled && (
        <CardContent className="px-4 pt-0">
          <CommuteZoneFareAutofill
            stops={stops}
            rows={rows}
            disabled={disabled}
            onApply={onZoneFaresApply}
          />
        </CardContent>
      )}

      {enabled && !expanded && (
        <CardContent className="px-4 pt-0">
          <p className="rounded-lg border border-dashed border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
            {rows.length} stop pairs. Expand the matrix to edit fares. Route total uses Start → End One Side.
          </p>
        </CardContent>
      )}

      {enabled && expanded && (
        <CardContent className="min-w-0 space-y-3 px-4 pt-0">
          <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">
              Enter the exact fare for each stop pair. Leave a plan blank if unavailable.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0 gap-2"
              disabled={disabled || rows.length === 0}
              onClick={onCopyFirstToAll}
            >
              <Copy className="h-4 w-4" />
              Copy first pair to all
            </Button>
          </div>

          {groups.map(([fromStopKey, groupRows]) => (
            <div key={fromStopKey} className="overflow-hidden rounded-xl border border-border">
              <div className="border-b border-border bg-muted/40 px-3 py-2 text-xs font-semibold">
                From {stopDisplayLabel(stopByKey.get(fromStopKey))}
              </div>
              <div className="divide-y divide-border">
                {groupRows.map((row) => (
                  <div
                    key={`${row.fromStopKey}:${row.toStopKey}`}
                    className="grid grid-cols-3 items-end gap-2 p-3 lg:grid-cols-[minmax(0,1fr)_112px_112px_112px]"
                  >
                    <div className="col-span-3 min-w-0 self-center lg:col-span-1">
                      <p className="break-words text-xs font-medium">To {stopDisplayLabel(stopByKey.get(row.toStopKey))}</p>
                    </div>
                    {FARE_FIELDS.map(({ key, label }) => (
                      <div key={key} className="min-w-0 space-y-1.5">
                        <Label htmlFor={`${row.fromStopKey}-${row.toStopKey}-${key}`} className="text-xs">
                          {label}
                        </Label>
                        <div className="relative">
                          <IndianRupee className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                          <Input
                            id={`${row.fromStopKey}-${row.toStopKey}-${key}`}
                            type="number"
                            min="0"
                            step="0.01"
                            inputMode="decimal"
                            className="h-11 rounded-xl pl-7 pr-2"
                            value={row[key] ?? ""}
                            disabled={disabled}
                            onChange={(event) => updateFare(
                              row.fromStopKey,
                              row.toStopKey,
                              key,
                              event.target.value
                            )}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </CardContent>
      )}
    </Card>
  )
}
