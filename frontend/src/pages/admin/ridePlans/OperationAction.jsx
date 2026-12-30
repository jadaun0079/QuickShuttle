import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ridePlansApi } from "@/lib/api";
import { EditorDialog, Failure, Field, Panel, RecordSummary, RequiredNote } from "./RidePlanShared";
import { operationKey, dateLabel, money } from "./ridePlanAdapters";
import { focusField } from "./ridePlanFormAdapters";
import { operationPayload } from "./operationFormAdapters";

export function OperationAction({ target, onClose, onSaved }) {
  const [form, setForm] = useState({ units: "", expiresAt: "", validityDays: "7", reason: "" });
  const [preview, setPreview] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(null), [errors, setErrors] = useState({});
  const key = useRef(operationKey()), compensation = target.action === "compensation", waiver = target.action === "waive";
  const change = (field, value) => { setForm((old) => ({ ...old, [field]: value })); setPreview(null); setErrors((old) => ({ ...old, [field]: "" })); key.current = operationKey(); };
  const perform = async (confirm) => {
    if (busy || (confirm && (!preview || preview.safeToApply === false))) return;
    setError(null); setErrors({}); setBusy(true);
    try {
      const payload = operationPayload(target.action, form, key.current);
      const response = await ridePlansApi.operation(target.collection, target.id, `${target.action}${confirm ? "" : "/preview"}`, payload);
      if (confirm) { onSaved(); onClose(); } else setPreview(response.data);
    } catch (failure) {
      if (failure.field) { setErrors({ [failure.field]: failure.message }); focusField(`operation-${failure.field}`); }
      else setError(failure);
    } finally { setBusy(false); }
  };
  const field = (name) => ({ id: `operation-${name}`, disabled: busy, value: form[name], error: errors[name], onChange: (event) => change(name, event.target.value) });
  return <EditorDialog open busy={busy} dirty={Boolean(form.reason || form.units || form.expiresAt)} onClose={onClose}
    title={waiver ? "Waive cancellation fee" : compensation ? "Issue replacement rides" : "Adjust rides or extend expiry"}
    help="Enter a reason, preview the exact impact, then confirm. Changes are audited and existing payment and ticket history is preserved."
    footer={<div className="flex flex-wrap justify-end gap-3"><Button variant="outline" disabled={busy} onClick={() => perform(false)}>Preview impact</Button><Button disabled={busy || !preview || preview.safeToApply === false} onClick={() => perform(true)}>{busy ? "Working…" : "Confirm audited operation"}</Button></div>}>
    <RequiredNote /><Failure error={error} />
    <p className="break-words text-xs text-muted-foreground">Record reference: {target.id}</p>
    <div className="grid gap-5 md:grid-cols-2">
      {!waiver && <Field {...field("units")} label={compensation ? "Replacement rides" : "Ride adjustment"} required={compensation || !form.expiresAt} optional={!compensation && Boolean(form.expiresAt)} type="number" step="1" min={compensation ? 1 : undefined} max={compensation ? 300 : undefined}
        help={compensation ? "Grant 1–300 personal replacement rides in a separate entitlement using the source coverage. Example: 1 ride for a service disruption." : "Use a positive number to add rides or a negative number to remove only available, uncommitted rides. Example: -1. Leave blank for expiry-only extension."} />}
      {!waiver && (compensation ? <Field {...field("validityDays")} label="Replacement validity (days)" required type="number" min="1" max="180" step="1" help="Validity for the new replacement entitlement. Choose 1–180 calendar days; 7 is the default." />
        : <Field {...field("expiresAt")} label="New expiry (IST)" optional type="datetime-local" step="1" help="Extend the existing expiry; shortening is not allowed. Blank keeps the current expiry. The server checks purchased validity." />)}
      <div className="md:col-span-2"><Field {...field("reason")} label="Reason for this operation" required maxLength="1000" help="Explain the customer case and business reason, for example: Replace one ride after operator cancellation. Use at least 4 characters." /></div>
    </div>
    {waiver && <p className="rounded-lg bg-muted p-3 text-sm">A waiver clears the outstanding obligation; it does not record a payment or bank refund.</p>}
    {!compensation && !waiver && <p className="text-sm text-muted-foreground">An adjustment does not automatically reactivate an expired or exhausted pack. Use replacement rides where appropriate.</p>}
    {preview && <Panel title="Review before confirming">
      {waiver ? <p>Outstanding amount to waive: <strong>{money(preview.outstandingPaise)}</strong></p> : compensation ? <p><strong>{preview.units} replacement rides</strong> · {preview.validityDays} days · expires {dateLabel(preview.expiresAt)}</p>
        : <div className="grid gap-3 sm:grid-cols-2"><p>Available rides: <strong>{preview.currentAvailable} → {preview.resultingAvailable}</strong></p><p>Expiry: {dateLabel(preview.currentExpiry)} → <strong>{dateLabel(preview.expiresAt)}</strong></p></div>}
      {preview.safeToApply === false && <p role="alert" className="text-sm text-destructive">The server rejected this impact. Update the fields and preview again.</p>}
      <details><summary className="cursor-pointer text-xs text-muted-foreground">Additional impact details</summary><div className="mt-3"><RecordSummary value={preview} /></div></details>
    </Panel>}
  </EditorDialog>;
}
