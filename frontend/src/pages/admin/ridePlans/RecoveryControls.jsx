import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ridePlansApi } from "@/lib/api";
import { Choice, Failure, Field, Panel, RequiredNote } from "./RidePlanShared";
import { operationKey } from "./ridePlanAdapters";
import { fieldError, focusField } from "./ridePlanFormAdapters";

export function RecoveryControls({ selectedRefundId, selectionVersion = 0, canRefund, canRunJobs, onSaved }) {
  const [kind, setKind] = useState(canRefund ? "refund" : "jobs"), [refundId, setRefundId] = useState(selectedRefundId || ""), [reason, setReason] = useState("");
  const [review, setReview] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(null), [errors, setErrors] = useState({});
  const key = useRef(operationKey());
  const invalidate = () => { setReview(null); setError(null); setErrors({}); key.current = operationKey(); };
  useEffect(() => { if (selectedRefundId) { setRefundId(selectedRefundId); setKind("refund"); setReview(null); key.current = operationKey(); } }, [selectedRefundId, selectionVersion]);
  const prepare = () => {
    setError(null); setErrors({});
    try {
      if (reason.trim().length < 4 || reason.trim().length > 1000) throw fieldError("reason", "Enter a clear recovery reason of 4–1000 characters.");
      if (kind === "refund" && !/^[a-f\d]{24}$/i.test(refundId.trim())) throw fieldError("refundId", "Choose a refund from the report, or enter its exact 24-character refund-operation ID.");
      setReview({ kind, refundId: refundId.trim(), reason: reason.trim() });
    } catch (failure) { setErrors({ [failure.field]: failure.message }); focusField(`recovery-${failure.field}`); }
  };
  const confirm = async () => {
    if (!review || busy) return;
    setBusy(true); setError(null);
    try {
      if (review.kind === "refund") await ridePlansApi.retryRefund(review.refundId, { reason: review.reason, idempotencyKey: key.current });
      else await ridePlansApi.runJobs({ reason: review.reason, limit: 50, idempotencyKey: key.current });
      setReview(null); key.current = operationKey(); await onSaved();
    } catch (failure) { setError(failure); } finally { setBusy(false); }
  };
  return <Panel title="Recovery operations"><RequiredNote /><Failure error={error} />
    <p className="text-sm text-muted-foreground">Select “Review refund recovery” on a refund report to fill its reference. Provider reconciliation checks the existing refund before any retry; it does not manually mark a bank refund completed.</p>
    <div className="grid gap-4 sm:grid-cols-2"><Choice label="Recovery action" value={kind} disabled={busy} help="Refund recovery reconciles one original refund operation. A maintenance run processes at most 50 due records using existing job safeguards." options={[...(canRefund ? [{ value: "refund", label: "Reconcile one refund" }] : []), ...(canRunJobs ? [{ value: "jobs", label: "Run bounded maintenance" }] : [])]} onChange={(value) => { setKind(value); invalidate(); }} />
      {kind === "refund" && <Field id="recovery-refundId" label="Refund operation reference" required error={errors.refundId} disabled={busy} value={refundId} help="Automatically filled from a refund report action. For a support case, use the refund-operation record ID, not a ticket PNR, Booking ID or payment order." onChange={(event) => { setRefundId(event.target.value); invalidate(); }} />}
      <div className="sm:col-span-2"><Field id="recovery-reason" label="Recovery reason" required maxLength="1000" value={reason} error={errors.reason} disabled={busy} help="Describe why this operation needs reconciliation or maintenance. Example: Check a processing refund after provider timeout." onChange={(event) => { setReason(event.target.value); invalidate(); }} /></div>
    </div><Button variant="outline" disabled={busy} onClick={prepare}>Review recovery action</Button>
    {review && <div className="space-y-3 rounded-lg border bg-muted p-4"><p className="break-words text-sm">{review.kind === "refund" ? `Reconcile refund ${review.refundId}.` : "Run one bounded maintenance batch, up to 50 due records."} Reason: {review.reason}</p><p className="text-xs text-muted-foreground">This confirmation uses the existing authorized backend operation. It cannot enable sales or manually approve a payment.</p><Button disabled={busy} onClick={confirm}>{busy ? "Processing…" : "Confirm recovery action"}</Button></div>}
  </Panel>;
}
