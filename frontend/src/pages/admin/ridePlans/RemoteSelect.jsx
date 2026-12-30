import { useEffect, useId, useMemo, useState } from "react";
import { ridePlansApi } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Field } from "./RidePlanShared";

export function RemoteSelect({ type, value, onChange, multiple = false, label, help, disabled, required, error, params = {}, onOptions }) {
  const id = useId(), [query, setQuery] = useState(""), [page, setPage] = useState(1), [data, setData] = useState({ items: [], selected: [] }), [loading, setLoading] = useState(true), [failure, setFailure] = useState("");
  const ids = (multiple ? value || [] : value ? [value] : []).map(String), idsKey = ids.join(","), paramsKey = JSON.stringify(params);
  useEffect(() => { setPage(1); }, [query, type, paramsKey]);
  useEffect(() => {
    let active = true;
    const timeout = setTimeout(async () => {
      setLoading(true); setFailure("");
      try {
        const selectedIds = idsKey ? idsKey.split(',') : [];
        const response = await ridePlansApi.lookups({ type, q: query.trim(), page, limit: 20, ids: selectedIds.slice(0, 100).join(','), ...JSON.parse(paramsKey) });
        for (let start = 100; active && start < selectedIds.length; start += 100) {
          const extra = await ridePlansApi.lookups({ type, limit: 1, ids: selectedIds.slice(start, start + 100).join(','), ...JSON.parse(paramsKey) });
          response.data.selected = [...(response.data.selected || []), ...(extra.data.selected || [])];
        }
        if (active) setData((old) => ({ ...response.data, items: page === 1 ? response.data.items || [] : [...new Map([...old.items, ...(response.data.items || [])].map((item) => [String(item.value), item])).values()] }));
      } catch (cause) { if (active) setFailure(cause.message || "Options could not be loaded."); }
      finally { if (active) setLoading(false); }
    }, query ? 250 : 0);
    return () => { active = false; clearTimeout(timeout); };
  }, [type, query, page, idsKey, paramsKey]);
  const availability = (item) => type === 'routes' && (item.active === false || item.eligible === false) ? 'Not currently eligible' : type === 'policies' && (item.status !== 'PUBLISHED' || item.legalConfigured === false) ? 'Not published / verified' : type === 'calendars' && item.status !== 'PUBLISHED' ? 'Not published' : item.unavailable ? 'Unavailable' : '';
  const known = useMemo(() => new Map([...(data.items || []), ...(data.selected || [])].map((item) => [String(item.value), item])), [data]);
  useEffect(() => { onOptions?.(known); }, [known, onOptions]);
  const choose = (item) => {
    const key = String(item.value), next = multiple ? ids.includes(key) ? ids.filter((itemId) => itemId !== key) : [...ids, key] : key;
    onChange(next, item);
  };
  return <Field label={label} help={help} required={required} error={error} hint={required ? "Required for this coverage or publication check." : undefined}>
    <div role="group" aria-label={`${label}${required ? ' (required)' : ''}`} aria-required={undefined} className="min-w-0 rounded-lg border bg-background p-3" tabIndex={-1}>
      <div className="mb-2 flex flex-wrap gap-2">{ids.map((key) => <span key={key} className="flex max-w-full items-center gap-2 rounded-md bg-muted px-2 py-1 text-xs"><span className="break-words">{known.get(key)?.label || `Saved selection (${key})`}{known.has(key) ? availability(known.get(key)) && ` · ${availability(known.get(key))}` : !loading && ' · missing or unavailable; retained'}</span>{!disabled && <button type="button" className="min-h-7 min-w-7 rounded hover:bg-background" aria-label={`Remove ${known.get(key)?.label || key}`} onClick={() => onChange(multiple ? ids.filter((itemId) => itemId !== key) : "")}>×</button>}</span>)}</div>
      {!disabled && <><input id={`${id}-search`} type="search" aria-label={`Search ${label}`} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${label.toLowerCase()}…`} className="min-h-10 w-full rounded border border-input bg-background px-3 text-sm" />
        <div className="mt-2 max-h-40 overflow-y-auto" aria-label={label}>{(data.items || []).map((item) => <label key={item.value} className="flex min-h-10 cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-muted"><input type={multiple ? "checkbox" : "radio"} name={id} checked={ids.includes(String(item.value))} disabled={item.unavailable} onChange={() => choose(item)} /><span className="min-w-0 break-words text-sm">{item.label}{(item.description || availability(item)) && <span className="block text-xs text-muted-foreground">{item.description || availability(item)}</span>}</span></label>)}</div>
        {loading ? <p role="status" className="mt-2 text-xs text-muted-foreground">Loading options…</p> : !data.items?.length && <p className="mt-2 text-xs text-muted-foreground">No matching options. Saved selections are retained.</p>}
        {data.hasMore && <Button type="button" size="sm" variant="ghost" disabled={loading} onClick={() => setPage((old) => old + 1)}>Load more options</Button>}</>}
      {failure && <p role="alert" className="mt-2 text-xs text-destructive">{failure}</p>}
    </div>
  </Field>;
}
