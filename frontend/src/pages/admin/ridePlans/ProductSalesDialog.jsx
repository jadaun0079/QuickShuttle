import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ridePlansApi } from "@/lib/api";
import { Failure, Field } from "./RidePlanShared";
import { operationKey } from "./ridePlanAdapters";
import { SALES_ACTION_LABELS } from "./productLifecycle";

export function ProductSalesDialog({ selection, onClose, onSaved }) {
  const { product, action } = selection;
  const [reason, setReason] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const key = useRef(operationKey()), pending = useRef(false);
  const submit = async (event) => {
    event.preventDefault();
    if (pending.current || reason.trim().length < 4) return;
    pending.current = true; setBusy(true); setError(null);
    try {
      const payload = { reason: reason.trim(), idempotencyKey: key.current };
      if (action === 'delete') await ridePlansApi.deleteProduct(product._id, payload);
      else await ridePlansApi.productAction(product._id, action, payload);
      onSaved(); onClose();
    } catch (failure) { setError(failure); }
    finally { pending.current = false; setBusy(false); }
  };
  return <Dialog open onOpenChange={(open) => { if (!open && !pending.current) onClose(); }}>
    <DialogContent className="w-[calc(100vw-2rem)] max-w-lg" aria-busy={busy}>
      <DialogHeader>
        <DialogTitle>{SALES_ACTION_LABELS[action]}</DialogTitle>
        <DialogDescription>{action === 'resume' ? 'This saved version will be visible for new purchases after configuration checks.'
          : action === 'delete' ? 'Remove this plan from the catalogue and stop new purchases. This action cannot be undone.'
          : 'Hide this plan from passengers and stop new purchases. You can turn sales on again later.'}</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        <p className="break-words font-semibold">{product.name} <span className="text-sm font-normal text-muted-foreground">· Version {product.version}</span></p>
        <p className="rounded-lg bg-muted p-3 text-sm">Existing purchases, remaining rides, validity and booked tickets continue under their purchased terms.</p>
        <Failure error={error} />
        <Field label="Reason for this change" value={reason} required minLength={4} maxLength={1000} disabled={busy}
          onChange={(event) => { setReason(event.target.value); key.current = operationKey(); }}
          help="A clear reason is required by the existing audit log." />
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" variant={action === 'delete' ? 'destructive' : 'default'} disabled={busy || reason.trim().length < 4}>
            {busy ? 'Saving…' : SALES_ACTION_LABELS[action]}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
