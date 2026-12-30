import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ridePlansApi } from "@/lib/api";
import { Empty, Failure, Panel, RecordSummary, StatusBadge } from "./RidePlanShared";
import { listItems, money } from "./ridePlanAdapters";
import { PriceForm } from "./PriceForm";

export function ProductPrices({ product, canEdit, editable, onSaved, onDirty, onBusy }) {
  const [rows, setRows] = useState([]), [draft, setDraft] = useState(null), [error, setError] = useState(null), [loading, setLoading] = useState(false), [cursor, setCursor] = useState(null);
  const allowEdit = canEdit ?? editable;
  const load = useCallback(async (nextCursor = null) => {
    setLoading(true); setError(null);
    try { const response = await ridePlansApi.prices(product._id, { cursor: nextCursor, limit: 25 }); setRows((old) => nextCursor ? [...old, ...listItems(response.data)] : listItems(response.data)); setCursor(response.data.nextCursor || null); }
    catch (failure) { setError(failure); } finally { setLoading(false); }
  }, [product._id]);
  useEffect(() => { let active = true; setLoading(true); ridePlansApi.prices(product._id, { limit: 25 }).then((response) => { if (active) { setRows(listItems(response.data)); setCursor(response.data.nextCursor || null); } }).catch((failure) => { if (active) setError(failure); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [product._id]);
  const cancel = () => { setDraft(null); onDirty?.(false); };
  return <Panel title="Prices and tax"><p className="text-sm text-muted-foreground">Set the whole pack price in rupees and verified fare-tax details. Changes to published prices take effect immediately for future quotes.</p><Failure error={error} />
    {!rows.length && <Empty loading={loading}>No price configured. Add an approved price before publication.</Empty>}
    <div className="mt-4 grid gap-3 md:grid-cols-2">{rows.map((price) => <div key={price._id} className="min-w-0 space-y-3 rounded-lg border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-xl">{money(price.amountPaise)}</strong><StatusBadge value={price.status} /></div><p className="text-sm text-muted-foreground">{String(price.scope?.type || 'ALL_ELIGIBLE').toLowerCase().replaceAll('_', ' ')} · Priority {price.priority || 0}</p>{price.discountBps > 0 ? <p className="text-xs text-muted-foreground">{price.discountBps / 100}% off · Original {money(Math.round(price.amountPaise * 10000 / (10000 - price.discountBps)))}</p> : null}<p className={`text-xs ${price.tax?.configured ? 'text-muted-foreground' : 'text-destructive'}`}>{price.tax?.configured ? `${price.tax.rateBps / 100}% fare tax · ${price.tax.inclusive ? 'included' : 'exclusive'}` : 'Tax configuration needs verification'}</p>
      <details><summary className="cursor-pointer text-xs">Price details</summary><div className="mt-3"><RecordSummary value={{ scope: price.scope, tax: price.tax, effectiveFrom: price.effectiveFrom, effectiveUntil: price.effectiveUntil }} /></div></details>
      {allowEdit && <Button type="button" variant="outline" disabled={loading || Boolean(draft)} onClick={() => { setDraft(price); onDirty?.(true); }}>{product.status === 'PUBLISHED' ? 'Edit price' : 'Edit draft price'}</Button>}
    </div>)}</div>
    {cursor && <Button type="button" variant="outline" disabled={loading} onClick={() => load(cursor)}>Load more prices</Button>}
    {allowEdit && !draft && <Button type="button" className="mt-4" variant="outline" disabled={loading} onClick={() => { setDraft({}); onDirty?.(true); }}>Add price configuration</Button>}
    {draft && <div className="mt-5"><PriceForm key={draft._id || 'new'} price={draft} product={product} onCancel={cancel} onDirty={onDirty} onBusy={onBusy} onSaved={async () => { await load(); onSaved(); cancel(); }} /></div>}
  </Panel>;
}
