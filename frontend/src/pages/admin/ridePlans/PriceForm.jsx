import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ridePlansApi } from "@/lib/api";
import { CoverageFields, coverageError } from "./CoverageFields";
import { Failure, Field, RequiredNote, Toggle } from "./RidePlanShared";
import { money, operationKey, pricePayload, rupeesForInput } from "./ridePlanAdapters";
import { fieldError, focusField, percentToBps, preservedDateTime, toLocalDateTime } from "./ridePlanFormAdapters";
import { verifyStopPairs } from "./coverageValidation";

export function PriceForm({ price, product, onSaved, onCancel, onDirty, onBusy }) {
  const [draft, setDraft] = useState(() => ({ ...(price || {}), amountRupees: rupeesForInput(price?.amountPaise), discountPercent: price?.discountBps == null ? '' : rupeesForInput(price.discountBps), priority: price?.priority ?? 0, scope: price?.scope || product.scope || { type: 'ALL_ELIGIBLE', includeReverse: true }, taxConfigured: price?.tax?.configured === true, inclusive: price?.tax?.inclusive !== false, taxPercent: price?.tax?.rateBps == null ? '' : rupeesForInput(price.tax.rateBps), taxCode: price?.tax?.code || '', effectiveFromInput: toLocalDateTime(price?.effectiveFrom), effectiveUntilInput: toLocalDateTime(price?.effectiveUntil), reason: '' }));
  const [errors, setErrors] = useState({}), [error, setError] = useState(null), [busy, setBusy] = useState(false), key = useRef(operationKey());
  const set = (name, value) => { setDraft((old) => ({ ...old, [name]: value })); setErrors((old) => ({ ...old, [({ reason: 'priceReason', scope: 'priceScope', effectiveUntilInput: 'priceUntil' })[name] || name]: '' })); key.current = operationKey(); onDirty?.(true); };
  const save = async () => {
    if (busy) return;
    setError(null); setErrors({});
    try {
      if (draft.reason.trim().length < 4) throw fieldError('priceReason', 'Explain this price revision in at least 4 characters.');
      let rateBps;
      try { rateBps = draft.taxPercent === '' && !draft.taxConfigured ? undefined : percentToBps(draft.taxPercent); } catch (failure) { throw fieldError('taxPercent', failure.message); }
      if (draft.taxConfigured && !draft.taxCode.trim()) throw fieldError('taxCode', 'Enter the actual approved invoice/tax code before marking tax verified.');
      if (coverageError(draft.scope)) throw fieldError('priceScope', coverageError(draft.scope));
      setBusy(true); onBusy?.(true);
      try { await verifyStopPairs(draft.scope, ridePlansApi.lookups); } catch (failure) { throw fieldError('priceScope', failure.message); }
      let effectiveFrom, effectiveUntil;
      try { effectiveFrom = preservedDateTime(draft.effectiveFromInput, draft.effectiveFrom); } catch (failure) { throw fieldError('effectiveFromInput', failure.message); }
      try { effectiveUntil = preservedDateTime(draft.effectiveUntilInput, draft.effectiveUntil); } catch (failure) { throw fieldError('priceUntil', failure.message); }
      if (effectiveFrom && effectiveUntil && new Date(effectiveUntil) <= new Date(effectiveFrom)) throw fieldError('priceUntil', 'Price end must follow its start.');
      let payload;
      try { payload = pricePayload({ ...draft, scope: JSON.stringify(draft.scope), rateBps, effectiveFrom, effectiveUntil }, product._id); }
      catch (failure) { throw fieldError(/discount/i.test(failure.message) ? 'discountPercent' : /priority/i.test(failure.message) ? 'priority' : 'amountRupees', failure.message); }
      await ridePlansApi.savePrice({ ...payload, tax: { ...(price?.tax || {}), ...payload.tax, ...(rateBps == null ? { rateBps: undefined } : {}) }, reason: draft.reason.trim(), idempotencyKey: key.current }, price?._id);
      onDirty?.(false); await onSaved();
    } catch (failure) { setError(failure); if (failure.field) { setErrors({ [failure.field]: failure.message }); focusField(failure.field); } }
    finally { setBusy(false); onBusy?.(false); }
  };
  const field = (name, label, props) => <Field name={name} label={label} value={draft[name]} onChange={(event) => set(name, event.target.value)} disabled={busy} error={errors[name]} {...props} />;
  const rate = Number(draft.taxPercent), total = Number(draft.amountRupees), cap = Number(product.creditCap), discount = Number(draft.discountPercent);
  const originalPaise = total > 0 && discount > 0 && discount < 100 ? Math.round(Math.round(total * 100) * 10000 / (10000 - Math.round(discount * 100))) : null;
  return <div className="space-y-5 rounded-xl border bg-background p-4"><RequiredNote /><Failure error={error} /><div className="grid items-start gap-5 lg:grid-cols-2"><div className="space-y-4"><div className="grid gap-4 sm:grid-cols-2">
    {field('amountRupees', 'Total price (₹)', { type: 'number', inputMode: 'decimal', step: '0.01', min: '0.01', required: true, help: 'Whole pack/pass price in rupees, e.g. 4000.50, not per ride. Up to two decimals; conversion is automatic.' })}
    {field('discountPercent', 'Discount (%)', { type: 'number', step: '0.01', min: '0', max: '99.99', optional: true, help: 'Enter the discount on the original price. Total price remains the final amount payable; the original price is calculated from it.' })}
    {field('taxPercent', 'Fare tax rate (%)', { type: 'number', step: '0.01', min: '0', max: '100', required: draft.taxConfigured, publicationRequired: true, hint: 'Required for verified tax and publication; an unverified draft may leave this blank.', help: 'Actual verified fare-tax percentage, e.g. 5 for 5% only if applicable. Cancellation-fee GST does not determine this rate.' })}
    {field('taxCode', 'Fare tax / invoice code', { required: draft.taxConfigured, publicationRequired: true, hint: 'Required for verified tax and publication.', help: 'Real accounting-approved invoice/tax identifier. Do not invent one to make publication pass.' })}
  </div><Toggle label="Tax configuration verified" publicationRequired checked={draft.taxConfigured} onChange={(next) => set('taxConfigured', next)} disabled={busy} help="Confirm only after the rate and invoice code have been verified. An unverified price can stay draft but cannot publish." /><Toggle label="Entered price includes tax" publicationRequired checked={draft.inclusive} onChange={(next) => set('inclusive', next)} disabled={busy} help="Current publication requires inclusive pricing. Tax is included in the entered total, not charged again." />
    {!draft.inclusive && <p className="text-xs text-destructive">Current publication requires tax-inclusive pricing.</p>}
    {total > 0 && <div className="rounded-lg bg-muted p-4 text-sm"><p>Total: <strong>{money(Math.round(total * 100))}</strong></p>{originalPaise && Number.isSafeInteger(originalPaise) ? <p>Original: {money(originalPaise)} · Savings: {money(originalPaise - Math.round(total * 100))}</p> : null}{cap > 0 && <p>Effective rate: {money(Math.round(total * 100 / cap))} / included ride ({cap} rides)</p>}{draft.taxConfigured && draft.inclusive && draft.taxCode.trim() && draft.taxPercent !== '' && rate >= 0 && rate <= 100 && <p className="mt-2 text-xs text-muted-foreground">Indicative included tax: {money(Math.round(total * 100 - total * 100 / (1 + rate / 100)))}. Final breakup uses saved server configuration.</p>}</div>}
  </div><div id="priceScope" tabIndex={-1}><CoverageFields value={draft.scope} onChange={(next) => set('scope', next)} disabled={busy} error={errors.priceScope} /></div></div>
    <details className="rounded-lg border p-3" open={Boolean(errors.priority || errors.effectiveFromInput || errors.priceUntil)}><summary className="cursor-pointer text-sm font-medium">Price timing and priority (optional)</summary><div className="mt-3 grid gap-4 md:grid-cols-3">
      {field('effectiveFromInput', 'Effective from (IST)', { type: 'datetime-local', step: 'any', optional: true, help: 'Inclusive start for new quotes. Blank means no start restriction; sold contracts stay unchanged.' })}
      {field('effectiveUntilInput', 'Effective until (IST)', { id: 'priceUntil', error: errors.priceUntil, type: 'datetime-local', step: 'any', optional: true, help: 'Exclusive end: price is unavailable at/after this time. Blank means no end restriction.' })}
      {field('priority', 'Price priority', { type: 'number', step: '1', help: 'Leave 0 for one price. Higher wins within the same scope specificity; equal-priority overlapping prices can block publication.' })}
    </div></details>
    <Field name="priceReason" label="Reason for price revision" required minLength={4} maxLength={1000} value={draft.reason} onChange={(event) => set('reason', event.target.value)} disabled={busy} error={errors.priceReason} help="Explain the business change in at least four characters, e.g. Initial approved monthly Flexi pricing. Saved in audit history." />
    <div className="flex flex-wrap gap-2"><Button type="button" disabled={busy} onClick={save}>{busy ? 'Saving price…' : 'Save price'}</Button><Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Cancel price edit</Button></div>
  </div>;
}
