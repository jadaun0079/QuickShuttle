import { Label } from "@/components/ui/label";
import { useMemo, useState } from "react";
import { createRouteStopKey } from "./routeUtils";

export function StopSearchGroupField({ stop, model, disabled, onChange }) {
  const selected = String(stop.stopGroupId || stop.stopKey || "");
  const [open, setOpen] = useState(false), [query, setQuery] = useState("");
  const current = model.groups.find((group) => group.id === selected);
  const choices = useMemo(() => open ? model.groups.filter((group) =>
    `${group.label} ${group.city} ${group.routeName}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 50) : [], [open, query, model.groups]);
  const known = choices.some((group) => group.id === selected);
  return <div className="min-w-0 space-y-1.5">
    <Label htmlFor={`search-group-${stop.stopKey}`} className="block text-xs font-medium text-muted-foreground">Passenger search location</Label>
    <div className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-border bg-muted/20 pl-3 text-sm">
      <span className="min-w-0 truncate text-xs font-medium" title={`${current?.label || stop.displayStopName || "This stop"}${current?.city ? ` · ${current.city}` : ""}`}>{current?.label || stop.displayStopName || "This stop"}{current?.city ? ` · ${current.city}` : ""}</span>
      <button type="button" disabled={disabled} onClick={() => { setOpen((value) => !value); setQuery(stop.displayStopName || ""); }}
        className="min-h-11 shrink-0 rounded-r-xl px-3 text-xs font-semibold text-primary hover:bg-secondary/30">{open ? "Close" : "Link / change"}</button>
    </div>
    {open ? <>
    <input type="search" aria-label="Find a passenger search location" placeholder="Search location, city or route" value={query} maxLength={100}
      onChange={(event) => setQuery(event.target.value)} disabled={disabled} className="min-h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" />
    <select id={`search-group-${stop.stopKey}`} value={selected} disabled={disabled}
      onChange={(event) => { onChange(event.target.value === "__separate__" ? createRouteStopKey() : event.target.value); setOpen(false); }}
      className="min-h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm">
      {!known ? <option value={selected}>{stop.displayStopName || "This stop"} · Current search location</option> : null}
      {choices.map((group) => <option key={group.id} value={group.id}>
        {group.label}{group.city ? ` · ${group.city}` : ""}{group.routeName ? ` · ${group.routeName}` : ""}
      </option>)}
      <option value="__separate__">Create a separate search location for this stop</option>
    </select>
    <p className="text-xs text-muted-foreground">Showing up to 50 matching locations. Refine the search for more.</p>
    <p className="text-xs leading-5 text-muted-foreground">Choose the same location for opposite-side pickup/drop points. Each route keeps its own map pin, stop key and fare.</p>
    {model.error ? <p className="text-xs text-destructive" role="alert">{model.error}{" "}
      <button type="button" onClick={model.retry} className="min-h-9 underline">Retry</button>
    </p> : null}
    </> : null}
  </div>;
}
