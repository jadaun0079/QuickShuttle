import { useCallback, useEffect, useMemo, useState } from "react"
import { IndianRupee, WandSparkles } from "lucide-react"
import toast from "react-hot-toast"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { applyTwoZoneCommuteFares, stopDisplayLabel } from "./routeUtils"

const FARE_FIELDS = [
  { key: "oneWay", label: "One Side" },
  { key: "returnTrip", label: "Up & Down" },
  { key: "monthly", label: "Monthly" },
]

const EMPTY_FARES = { oneWay: "", returnTrip: "", monthly: "" }

function ZoneFareFields({ groupKey, label, caption, fares, disabled, onChange }) {
  return (
    <div className="rounded-lg border border-border bg-background p-3">
      <div className="mb-3">
        <p className="text-sm font-semibold text-foreground">{label}</p>
        <p className="text-xs text-muted-foreground">{caption}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {FARE_FIELDS.map(({ key, label: fareLabel }) => (
          <div key={key} className="space-y-1.5">
            <Label htmlFor={`${groupKey}-${key}`} className="text-xs">
              {fareLabel}
            </Label>
            <div className="relative">
              <IndianRupee className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                id={`${groupKey}-${key}`}
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                className="pl-8"
                value={fares[key]}
                disabled={disabled}
                onChange={(event) => onChange(groupKey, key, event.target.value)}
                placeholder="Not available"
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function CommuteZoneFareAutofill({ stops, rows, disabled, onApply }) {
  const stopCount = stops.length
  const [splitAfterStop, setSplitAfterStop] = useState(() => Math.max(1, Math.floor(stopCount / 2)))
  const [fareGroups, setFareGroups] = useState({
    zoneOne: { ...EMPTY_FARES },
    zoneTwo: { ...EMPTY_FARES },
    crossZone: { ...EMPTY_FARES },
  })

  useEffect(() => {
    setSplitAfterStop((current) => {
      const boundary = Number(current)
      if (Number.isInteger(boundary) && boundary >= 1 && boundary < stopCount) return boundary
      return Math.max(1, Math.floor(stopCount / 2))
    })
  }, [stopCount])

  const boundary = Number(splitAfterStop)
  const hasValidBoundary = Number.isInteger(boundary) && boundary >= 1 && boundary < stopCount
  const rangeLabels = useMemo(() => {
    if (!hasValidBoundary) {
      return { zoneOne: "Choose a valid split", zoneTwo: "Choose a valid split", crossZone: "Choose a valid split" }
    }
    return {
      zoneOne: `Stops 1–${boundary}`,
      zoneTwo: `Stops ${boundary + 1}–${stopCount}`,
      crossZone: `Stops 1–${boundary} → ${boundary + 1}–${stopCount}`,
    }
  }, [boundary, hasValidBoundary, stopCount])

  const splitStopLabel = hasValidBoundary
    ? stopDisplayLabel(stops[boundary - 1])
    : ""

  const updateFare = useCallback((groupKey, fareKey, value) => {
    setFareGroups((current) => ({
      ...current,
      [groupKey]: { ...current[groupKey], [fareKey]: value },
    }))
  }, [])

  const handleApply = useCallback(() => {
    if (!hasValidBoundary) {
      toast.error(`Zone 1 must end between Stop 1 and Stop ${Math.max(1, stopCount - 1)}.`)
      return
    }

    const values = Object.values(fareGroups).flatMap((group) => Object.values(group))
    const hasInvalidFare = values.some((value) => {
      if (value === "" || value == null) return false
      const amount = Number(value)
      return !Number.isFinite(amount) || amount < 0
    })
    if (hasInvalidFare) {
      toast.error("Zone fares must be valid non-negative amounts.")
      return
    }
    const hasEmptyZone = Object.values(fareGroups).some(
      (group) => !Object.values(group).some((value) => Number(value) > 0)
    )
    if (hasEmptyZone) {
      toast.error("Enter at least one fare for Zone 1, Zone 2 and cross-zone travel.")
      return
    }

    const updatedRows = applyTwoZoneCommuteFares({
      rows,
      stops,
      splitAfterStop: boundary,
      zoneOneFares: fareGroups.zoneOne,
      zoneTwoFares: fareGroups.zoneTwo,
      crossZoneFares: fareGroups.crossZone,
    })
    onApply(updatedRows)
    toast.success(`${updatedRows.length} stop-pair fares filled from the two zones.`)
  }, [boundary, fareGroups, hasValidBoundary, onApply, rows, stopCount, stops])

  if (stopCount < 2) return null

  return (
    <div className="space-y-3 rounded-xl border border-primary/25 bg-primary/5 p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <WandSparkles className="h-4 w-4 text-primary" />
            Two-zone fare auto-fill
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Stop numbers include Start as Stop 1. Blank or ₹0 keeps that plan unavailable.
          </p>
        </div>
        <div className="w-full space-y-1.5 sm:w-72">
          <Label htmlFor="zone-split-after-stop" className="text-xs">
            Zone 1 ends after stop number
          </Label>
          <Input
            id="zone-split-after-stop"
            type="number"
            min="1"
            max={Math.max(1, stopCount - 1)}
            step="1"
            inputMode="numeric"
            value={splitAfterStop}
            disabled={disabled}
            onChange={(event) => setSplitAfterStop(event.target.value)}
          />
          {splitStopLabel && (
            <p className="text-xs text-muted-foreground">Zone 1 ends at Stop {boundary}: {splitStopLabel}</p>
          )}
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-3">
        <ZoneFareFields
          groupKey="zoneOne"
          label="Within Zone 1"
          caption={rangeLabels.zoneOne}
          fares={fareGroups.zoneOne}
          disabled={disabled}
          onChange={updateFare}
        />
        <ZoneFareFields
          groupKey="zoneTwo"
          label="Within Zone 2"
          caption={rangeLabels.zoneTwo}
          fares={fareGroups.zoneTwo}
          disabled={disabled}
          onChange={updateFare}
        />
        <ZoneFareFields
          groupKey="crossZone"
          label="Cross-zone travel"
          caption={rangeLabels.crossZone}
          fares={fareGroups.crossZone}
          disabled={disabled}
          onChange={updateFare}
        />
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          Apply replaces all current pair fares. Apply again after changing stops, then save the route.
        </p>
        <Button
          type="button"
          className="shrink-0 gap-2"
          disabled={disabled || rows.length === 0 || !hasValidBoundary}
          onClick={handleApply}
        >
          <WandSparkles className="h-4 w-4" />
          Apply zone fares to {rows.length} pairs
        </Button>
      </div>
    </div>
  )
}
