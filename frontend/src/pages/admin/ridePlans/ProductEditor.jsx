import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ridePlansApi } from "@/lib/api";
import { Choice, EditorDialog, Failure, Field, Panel, RequiredNote } from "./RidePlanShared";
import { operationKey } from "./ridePlanAdapters";
import { focusField } from "./ridePlanFormAdapters";
import { initialProduct, expectedKind, productPayload } from "./productFormAdapters";
import { ProductFields } from "./ProductFields";
import { ProductPrices } from "./ProductPrices";
import { ProductReview } from "./ProductReview";
import { coverageError } from "./CoverageFields";
import { verifyStopPairs } from "./coverageValidation";

const sections = ['Plan details', 'Coverage & rules', 'Price & tax', 'Policies & availability', 'Review & publish'];
export function ProductEditor({ product, canEdit, canPublish, onClose, onSaved }) {
  const key = useRef(operationKey()), codeEdited = useRef(Boolean(product?.code));
  const [draft, setDraft] = useState(() => initialProduct(product)), [record, setRecord] = useState(product), [section, setSection] = useState(0), [preview, setPreview] = useState(null), [context, setContext] = useState({}), [dirty, setDirty] = useState(false), [priceDirty, setPriceDirty] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(null), [errors, setErrors] = useState({}), [notice, setNotice] = useState(''), [action, setAction] = useState(null);
  const [priceBusy, setPriceBusy] = useState(false);
  const editable = canEdit && (!record || record.status === 'DRAFT');
  const set = (name, value) => {
    if (name === 'code') codeEdited.current = true;
    setDraft((old) => ({ ...old, [name]: value, ...(name === 'name' && !record && !codeEdited.current ? { code: value.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '') } : {}) }));
    setErrors((old) => ({ ...old, [name]: '' })); setNotice(''); key.current = operationKey(); if (name !== 'reason') { setPreview(null); setDirty(true); }
  };
  const run = async (kind) => {
    if (busy) return;
    setError(null); setErrors({}); setNotice('');
    try {
      if (priceDirty) throw new Error('Save or cancel the open price edit first.');
      if (kind === 'save') {
        const payload = productPayload(draft); setBusy(true);
        if (draft.scope.type === 'STOP_PAIR' && draft.scope.stopPairs?.length && !coverageError(draft.scope)) {
          try { await verifyStopPairs(draft.scope, ridePlansApi.lookups); } catch (failure) { throw Object.assign(failure, { field: 'scope' }); }
        }
        const response = await ridePlansApi.saveProduct({ ...payload, idempotencyKey: key.current }, record?._id);
        setRecord(response.data); setDraft(initialProduct(response.data)); setDirty(false); setPreview(null); key.current = operationKey(); setNotice('Draft saved. Continue through price, policies and review.'); onSaved();
      } else if (kind === 'preview') {
        if (!record || dirty) throw new Error('Save changed plan details before requesting the server preview.');
        setBusy(true);
        if (coverageError(draft.scope)) throw Object.assign(new Error(coverageError(draft.scope)), { field: 'scope' });
        try { await verifyStopPairs(draft.scope, ridePlansApi.lookups); } catch (failure) { throw Object.assign(failure, { field: 'scope' }); }
        const response = await ridePlansApi.productAction(record._id, 'preview', { context }); setPreview(response.data); setSection(4);
      } else {
        if (draft.reason.trim().length < 4) { setSection(4); throw Object.assign(new Error('Enter a clear audit reason of at least 4 characters.'), { field: 'reason' }); }
        if (kind === 'publish' && (!preview?.ready || dirty)) throw new Error('Run a fresh successful preview before publishing.');
        setBusy(true); const response = await ridePlansApi.productAction(record._id, kind, { reason: draft.reason.trim(), idempotencyKey: key.current });
        onSaved(); setAction(null);
        if (kind === 'duplicate') { setRecord(response.data); setDraft(initialProduct(response.data)); setPreview(null); setDirty(false); setSection(0); key.current = operationKey(); setNotice('New draft version created. Existing purchases retain their terms.'); }
        else onClose();
      }
    } catch (failure) {
      setError(failure);
      if (failure.field) { setErrors({ [failure.field]: failure.message }); setSection(['name', 'code', 'productFamily', 'creditCap', 'validityDays', 'operatingDateCount'].includes(failure.field) ? 0 : failure.field === 'reason' ? 4 : /sale|display/i.test(failure.field) ? 3 : 1); focusField(failure.field); }
    } finally { setBusy(false); }
  };
  const footer = <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted-foreground">{dirty || priceDirty ? 'Unsaved changes' : record ? `Saved version ${record.version} · ${record.status.toLowerCase()}` : 'New plan draft'}</p><div className="flex flex-wrap gap-2">{section > 0 && <Button type="button" variant="outline" disabled={busy || priceDirty} onClick={() => setSection((old) => old - 1)}>Back</Button>}{editable && <Button type="button" disabled={busy || priceDirty} onClick={() => run('save')}>{busy ? 'Working…' : 'Save draft'}</Button>}{section < 4 ? <Button type="button" variant="outline" disabled={busy || priceDirty} onClick={() => setSection((old) => old + 1)}>Next section</Button> : <Button type="button" variant="outline" disabled={busy || !record || dirty || priceDirty} onClick={() => run('preview')}>Preview checkout & readiness</Button>}{section === 4 && record?.status === 'DRAFT' && canPublish && <Button type="button" disabled={busy || !preview?.ready || dirty || priceDirty} onClick={() => setAction('publish')}>Publish ready version</Button>}</div></div>;
  return <EditorDialog open onClose={onClose} dirty={dirty || priceDirty} busy={busy || priceBusy} title={record ? `${record.name} · version ${record.version}` : 'Create a ride plan'} help="Complete plan details, coverage, price and policies, then review server publication checks. Each field has a clickable guide. Saved drafts are not available for passenger purchase." footer={footer}>
    <RequiredNote /><Failure error={error} />{notice && <p role="status" className="rounded-lg bg-muted p-3 text-sm">{notice}</p>}
    {!editable && <p className="rounded-lg bg-muted p-3 text-sm">This version is read-only. Create a new draft version to change future sales. Sold terms stay unchanged.</p>}
    {record?.entitlementKind && record.entitlementKind !== expectedKind(draft.productFamily) && <p role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive">Saved type mismatch. Explicitly saving sets {draft.productFamily === 'FLEXI' ? 'Scheduled Flexi' : 'Flexible Pack'}. No records change on load.</p>}
    <div className="sm:hidden"><Choice label="Editor section" value={section} onChange={(next) => setSection(Number(next))} disabled={busy || priceDirty} options={sections.map((label, value) => ({ value, label: `${value + 1}. ${label}` }))} help="Switch sections without losing entered values. Save or cancel an open price edit before switching." /></div>
    <nav aria-label="Plan editor sections" className="hidden gap-2 sm:grid sm:grid-cols-5">{sections.map((label, index) => <button key={label} type="button" disabled={busy || priceDirty} aria-current={section === index ? 'step' : undefined} onClick={() => setSection(index)} className={`min-h-12 rounded-lg border p-2 text-left text-sm ${section === index ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted'}`}><span className="mr-2 text-xs">{index + 1}.</span>{label}</button>)}</nav>
    <ProductFields section={section} draft={draft} set={set} disabled={!editable || busy} errors={errors} />
    <div hidden={section !== 2}>{record ? <ProductPrices key={record._id} product={record} canEdit={canEdit} editable={editable} onBusy={setPriceBusy} onDirty={(next) => { setPriceDirty(next); if (next) setPreview(null); }} onSaved={() => { setPreview(null); onSaved(); }} /> : <Panel title="Save the plan first"><p className="text-sm text-muted-foreground">Save the basic draft to create its version, then add its price in rupees.</p></Panel>}</div>
    {section === 4 && <><ProductReview draft={draft} record={record} preview={preview} onSection={setSection} context={context} onContext={(next) => { setContext(next); setPreview(null); }} /><Field name="reason" label="Reason / audit note" value={draft.reason} onChange={(event) => set('reason', event.target.value)} required minLength={4} maxLength={1000} disabled={busy} error={errors.reason} help="Required for explicit plan/version changes. Explain why in at least four characters. This is recorded in audit history." />
      {record && <details className="rounded-lg border p-4"><summary className="cursor-pointer font-medium">Version actions</summary><p className="my-3 text-sm text-muted-foreground">New revisions affect future sales. Pause/archive stops new sales without deleting issued tickets.</p><div className="flex flex-wrap gap-2">{canEdit && <Button type="button" variant="outline" disabled={busy || dirty || priceDirty} onClick={() => setAction('duplicate')}>Create next draft version</Button>}{canPublish && record.status === 'PUBLISHED' && <Button type="button" variant="outline" disabled={busy} onClick={() => setAction('pause')}>Pause new sales</Button>}{canPublish && record.status !== 'ARCHIVED' && <Button type="button" variant="outline" disabled={busy || dirty} onClick={() => setAction('archive')}>Archive sales version</Button>}</div></details>}
    </>}
    {action && <div role="alert" className="space-y-3 rounded-lg border bg-muted p-4"><p className="font-medium">Confirm {action === 'duplicate' ? 'new draft revision' : action}?</p><p className="text-sm text-muted-foreground">{action === 'publish' ? 'This publishes the saved version for future sales, subject to deployment readiness. Existing purchases keep their contracts.' : 'This is an audited lifecycle action. Existing issued tickets are retained.'}</p><div className="flex gap-2"><Button type="button" disabled={busy} onClick={() => run(action)}>Confirm {action}</Button><Button type="button" variant="outline" disabled={busy} onClick={() => setAction(null)}>Keep editing</Button></div></div>}
    {section !== 4 && editable && <Field name="reason" label="Reason / audit note" value={draft.reason} onChange={(event) => set('reason', event.target.value)} required minLength={4} maxLength={1000} disabled={busy} error={errors.reason} help="Required to save a changed plan. Explain the business reason in at least four characters." />}
  </EditorDialog>;
}
