import { memo, useCallback, useState } from "react"
import { Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import { ExistingStopsPicker } from "./ExistingStopsPicker"
import { RouteStopFields } from "./RouteStopFields"

export const RouteStopCard = memo(function RouteStopCard({ stop, index, count, saving, stopGroups,
  updateStop, onPlaceResolved, onRemove, onUseSavedStop, PlacesInput, inputClass }) {
  const isStart = index === 0
  const isEnd = index === count - 1
  const label = `Stop ${index + 1}${isStart ? " · Start" : isEnd ? " · End" : ""}`
  const [entryMode, setEntryMode] = useState("manual")
  const [pickerOpen, setPickerOpen] = useState(false)
  const applySaved = useCallback((selected) => {
    if (!selected.length) return
    onUseSavedStop(index, selected[0])
    setPickerOpen(false)
  }, [index, onUseSavedStop])

  return (
    <div role="group" aria-label={label} className={cn(
      "min-w-0 rounded-xl border border-border/80 bg-card shadow-sm focus-within:border-primary/30",
      (isStart || isEnd) && "border-primary/25"
    )}>
      <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-t-xl border-b border-border/70 px-3 py-1.5", (isStart || isEnd) && "bg-secondary/15")}>
        <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2">
          <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold tabular-nums", isStart || isEnd ? "bg-primary text-primary-foreground" : "bg-muted text-primary")}>{index + 1}</span>
          <h3 className="hidden min-w-0 truncate text-sm font-semibold sm:block" title={stop.displayStopName || label}>{stop.displayStopName || label}</h3>
          {isStart || isEnd ? <span className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">{isStart ? "Start" : "End"}</span> : null}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Label htmlFor={`stop-entry-${stop.stopKey}`} className="sr-only">Stop details</Label>
          <select id={`stop-entry-${stop.stopKey}`} value={entryMode} disabled={saving}
            onChange={(event) => { setEntryMode(event.target.value); setPickerOpen(event.target.value === "saved") }}
            className="h-11 w-40 min-w-0 rounded-lg border border-input bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-primary/15">
            <option value="manual">Enter manually</option>
            <option value="saved">Use an existing stop</option>
          </select>
          {entryMode === "saved" && !pickerOpen ? <Button type="button" variant="outline" className="h-11 rounded-lg px-2 text-xs" disabled={saving}
            onClick={() => setPickerOpen(true)}>Choose existing stop</Button> : null}
          {!isStart && !isEnd ? <Button type="button" variant="ghost" size="icon" className="h-11 w-11 rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            onClick={() => onRemove(index)} aria-label="Remove stop"><Trash2 className="h-3.5 w-3.5" /></Button> : null}
        </div>
      </div>
      <div className="space-y-3 p-3">
        {entryMode === "saved" && pickerOpen ? <ExistingStopsPicker model={stopGroups} disabled={saving}
          label={`Saved stops for Stop ${index + 1}`} onUse={applySaved} onCancel={() => setPickerOpen(false)} /> : null}
        <RouteStopFields stop={stop} index={index} isStart={isStart} saving={saving} stopGroups={stopGroups}
          updateStop={updateStop} onPlaceResolved={onPlaceResolved} PlacesInput={PlacesInput} inputClass={inputClass} />
      </div>
    </div>
  )
})
