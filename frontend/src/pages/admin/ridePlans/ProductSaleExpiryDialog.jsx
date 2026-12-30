import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ridePlansApi } from "@/lib/api";
import { Failure, Field, Toggle } from "./RidePlanShared";
import { dateLabel, operationKey } from "./ridePlanAdapters";
import { preservedDateTime, toLocalDateTime } from "./ridePlanFormAdapters";

export function ProductSaleExpiryDialog({ product, onClose, onSaved }) {
  const [expiry, setExpiry] = useState(() => toLocalDateTime(product.saleUntil));
  const [noExpiry, setNoExpiry] = useState(!product.saleUntil);
  const [reason, setReason] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const key = useRef(operationKey()), pending = useRef(false);
  const change = (setter, value) => { setter(value); key.current = operationKey(); setError(null); };
  const submit = async (event) => {
    event.preventDefault();
    if (pending.current || reason.trim().length < 4) return;
    try {
      const saleUntil = noExpiry ? null : preservedDateTime(expiry, product.saleUntil);
      if (!noExpiry && (!saleUntil || new Date(saleUntil) <= new Date() || (product.saleFrom && new Date(saleUntil) <= new Date(product.saleFrom))))
        throw new Error('Sale end must be in the future and after the sale start.');
      pending.current = true; setBusy(true); setError(null);
      await ridePlansApi.updateProductSaleExpiry(product._id, {
        saleUntil, expectedSaleUntil: product.saleUntil || null, reason: reason.trim(), idempotencyKey: key.current,
      });
      onSaved(); onClose();
    } catch (failure) { setError(failure); }
    finally { pending.current = false; setBusy(false); }
  };
  const unchanged = noExpiry ? !product.saleUntil : expiry === toLocalDateTime(product.saleUntil);
  return <Dialog open onOpenChange={(open) => { if (!open && !pending.current) onClose(); }}>
    <DialogContent className="max-h-[90dvh] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto" aria-busy={busy}>
      <DialogHeader>
        <DialogTitle>Edit sale expiry</DialogTitle>
        <DialogDescription>Update when new purchases end for this existing plan version.</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1"><p className="break-words font-semibold">{product.name}</p>
          <p className="text-sm text-muted-foreground">Current sale end: {product.saleUntil ? `${dateLabel(product.saleUntil)} IST` : 'No expiry'}</p></div>
        <Failure error={error} />
        <Toggle label="No expiry" checked={noExpiry} disabled={busy} onChange={(value) => change(setNoExpiry, value)} help="Sales have no end date. The existing On/Off switch still controls new purchases." />
        {!noExpiry && <Field label="Sale ends (IST)" name="saleUntil" type="datetime-local" step="any" required disabled={busy}
          value={expiry} onChange={(event) => change(setExpiry, event.target.value)} hint="Choose a future date and time in India Standard Time." />}
        <p className="rounded-lg bg-muted p-3 text-sm">Purchased pack validity and remaining rides stay unchanged. This does not turn paused sales on.</p>
        <Field label="Reason for this change" value={reason} required minLength={4} maxLength={1000} disabled={busy}
          onChange={(event) => change(setReason, event.target.value)} help="Recorded in the plan audit history." />
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || unchanged || reason.trim().length < 4}>{busy ? 'Saving…' : 'Save sale expiry'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
