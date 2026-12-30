import { useId, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ArrowRight, Check, Library, Search, X } from "lucide-react"
import { routeActionClass, routeInputClass } from "./routeFormStyles"

export function ExistingStopsPicker({ model, multiple = false, disabled, label = "Saved stops", onUse, onCancel }) {
  const id = useId()
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState([])
  const matches = useMemo(() => {
    const search = query.trim().toLowerCase()
    return model.savedStops.filter((stop) =>
      `${stop.displayStopName} ${stop.stopName} ${stop.city} ${stop.routeName}`.toLowerCase().includes(search))
  }, [model.savedStops, query])
  const choices = matches.slice(0, 50)
  const select = (key, checked) => setSelected((current) => multiple
    ? checked ? [...current, key] : current.filter((item) => item !== key)
    : [key])
  const useSelected = () => {
    const byId = new Map(model.savedStops.map((stop) => [stop.id, stop]))
    onUse(selected.map((key) => byId.get(key)).filter(Boolean))
    setSelected([])
  }
  return (
    <div className="min-w-0 overflow-hidden rounded-2xl border border-primary/15 bg-card shadow-sm">
      <div className="flex items-start justify-between gap-3 border-b border-border bg-secondary/15 p-4"><div className="flex items-start gap-2.5"><Library className="mt-0.5 h-4 w-4 text-primary" /><div><p className="text-sm font-semibold">Your stop library</p><p className="mt-1 text-xs text-muted-foreground">Reuse saved locations with their map coordinates.</p></div></div><Button type="button" variant="ghost" size="icon" className="h-9 w-9 rounded-xl" disabled={disabled} onClick={onCancel} aria-label="Close stop library"><X className="h-4 w-4" /></Button></div>
      <div className="space-y-4 p-4">
      <div className="space-y-2">
        <Label htmlFor={`${id}-query`} className="text-xs font-medium text-muted-foreground">{label}</Label>
        <div className="relative"><Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted-foreground" />
        <Input id={`${id}-query`} type="search" value={query} disabled={disabled} maxLength={150}
          className={`${routeInputClass} pl-10`}
          placeholder="Search stop, address, city or route" onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault() }} />
        </div>
      </div>
      {model.loading ? <p role="status" className="text-sm text-muted-foreground">Loading saved stops…</p>
        : model.error ? <div role="alert" className="space-y-2 text-sm text-destructive">
          <p>{model.error}</p><Button type="button" variant="outline" onClick={model.retry} disabled={disabled}>Retry</Button>
        </div>
        : <>
          <div className="flex items-center justify-between text-[11px] text-muted-foreground"><span>{matches.length} matching locations</span><span className="font-semibold text-primary">{selected.length} selected</span></div>
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1" role="group" aria-label={label}>
            {choices.map((stop, index) => <label key={stop.id} htmlFor={`${id}-${index}`}
              className={`flex min-h-16 cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${selected.includes(stop.id) ? "border-primary/30 bg-secondary/20" : "border-border/70 hover:border-primary/20 hover:bg-muted/40"}`}>
              <input id={`${id}-${index}`} type={multiple ? "checkbox" : "radio"} name={`${id}-selection`}
                className="mt-1 h-4 w-4 shrink-0 accent-primary" disabled={disabled}
                checked={selected.includes(stop.id)} onChange={(event) => select(stop.id, event.target.checked)} />
              <span className="min-w-0 break-words text-sm">
                <span className="block font-medium">{stop.displayStopName}{stop.city ? ` · ${stop.city}` : ""}</span>
                <span className="mt-1 block text-xs leading-5 text-muted-foreground">{stop.stopName}</span>
                {stop.routeName ? <span className="mt-1 block text-[10px] font-medium text-muted-foreground">{stop.routeName}</span> : null}
              </span>
              {selected.includes(stop.id) ? <span aria-hidden="true" className="ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">{multiple ? selected.indexOf(stop.id) + 1 : <Check className="h-3 w-3" />}</span> : null}
            </label>)}
            {!matches.length ? <p className="px-2 py-3 text-sm text-muted-foreground">No saved stops found.</p> : null}
          </div>
          {matches.length > choices.length ? <p className="text-xs text-muted-foreground">Showing 50 of {matches.length} matches. Refine the search to see more.</p> : null}
        </>}
      {multiple ? <p className="text-xs leading-relaxed text-muted-foreground">
        Stops follow your selection order. An empty route uses them as Start and End; other routes add them before End.
      </p> : null}
      <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row">
        <Button type="button" className={routeActionClass} disabled={disabled || model.loading || Boolean(model.error) || !selected.length} onClick={useSelected}>
          {multiple ? `Add selected stops (${selected.length})` : "Use selected stop"}
          <ArrowRight className="h-4 w-4" />
        </Button>
        <Button type="button" variant="ghost" className={routeActionClass} disabled={disabled} onClick={onCancel}>Cancel selection</Button>
      </div>
      </div>
    </div>
  )
}
