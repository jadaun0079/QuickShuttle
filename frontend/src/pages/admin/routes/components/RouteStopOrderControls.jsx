import { useState } from "react"
import { toast } from "react-hot-toast"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ArrowDownUp, ArrowRight, ChevronDown } from "lucide-react"
import { routeInputClass, routeActionClass } from "./routeFormStyles"

export function RouteStopOrderControls({ count, disabled, onMove }) {
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const replace = () => {
    try {
      if (from.trim() && to.trim() && Number(from) === Number(to)) throw new Error("Choose two different stop numbers.")
      onMove(from, to)
    } catch (error) {
      toast.error(error.message || "Could not reorder stops.")
    }
  }
  return (
    <details className="group rounded-xl border border-border/80 bg-card px-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-xs font-medium [&::-webkit-details-marker]:hidden"><ArrowDownUp className="h-3.5 w-3.5 text-primary" />Reorder stops<ChevronDown className="ml-auto h-3.5 w-3.5 transition-transform group-open:rotate-180" /></summary>
      <div className="grid max-w-md grid-cols-[1fr_auto_1fr] items-end gap-3 pb-3 sm:grid-cols-[112px_auto_112px_auto]">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="move-stop-from" className="text-xs text-muted-foreground">From stop number</Label>
          <Input id="move-stop-from" className={`${routeInputClass} bg-card`} inputMode="numeric" value={from} disabled={disabled}
            placeholder={`1–${count}`} onChange={(event) => setFrom(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); replace() } }} />
        </div>
        <ArrowRight className="mb-3.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="move-stop-to" className="text-xs text-muted-foreground">To stop number</Label>
          <Input id="move-stop-to" className={`${routeInputClass} bg-card`} inputMode="numeric" value={to} disabled={disabled}
            placeholder={`1–${count}`} onChange={(event) => setTo(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); replace() } }} />
        </div>
        <Button type="button" disabled={disabled || count < 2} onClick={replace} className={`${routeActionClass} col-span-3 sm:col-span-1`}>
          <ArrowDownUp className="h-4 w-4" />Replace
        </Button>
      </div>
      <p className="pb-3 text-[11px] leading-relaxed text-muted-foreground">
        Stop 1 is Start; Stop {count} is End. Replace moves the selected stop to the new position and shifts the stops in between.
      </p>
    </details>
  )
}
