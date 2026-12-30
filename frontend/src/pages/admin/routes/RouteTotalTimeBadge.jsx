import { useMemo } from "react"
import { Clock3 } from "lucide-react"

const formatMinutes = (mins) => {
  if (mins < 60) return `${mins} min`
  const hours = Math.floor(mins / 60)
  const rest = mins % 60
  return rest ? `${hours}h ${rest}m` : `${hours}h`
}

/** Total travel time from the first stop to the last stop. */
export function RouteTotalTimeBadge({ stops }) {
  const totalMins = useMemo(
    () =>
      (Array.isArray(stops) ? stops : [])
        .slice(1)
        .reduce((sum, stop) => sum + Math.max(0, Math.round(Number(stop?.time_from_prev_mins) || 0)), 0),
    [stops],
  )
  const stopCount = Array.isArray(stops) ? stops.length : 0

  return (
    <div
      className="flex items-center gap-3"
      role="status"
      aria-live="polite"
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-secondary/30">
        <Clock3 className="h-4 w-4 text-primary" />
      </div>
      <div className="leading-tight">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          Total time · {stopCount} stops
        </p>
        <p className="text-lg font-bold tabular-nums text-foreground">{formatMinutes(totalMins)}</p>
      </div>
    </div>
  )
}
