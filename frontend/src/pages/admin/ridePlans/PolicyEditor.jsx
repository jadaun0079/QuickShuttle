import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ridePlansApi } from "@/lib/api";
import { Choice, EditorDialog, Failure, Field, Panel, RequiredNote, StatusBadge, Toggle } from "./RidePlanShared";
import { dateLabel, operationKey } from "./ridePlanAdapters";
import { POLICY_OPTIONS, policyDraft, policyPayload } from "./policyFormAdapters";

export function PolicyEditor({ policy, canEdit, canPublish, onClose, onSaved }) {
  const [record, setRecord] = useState(policy || {}), [draft, setDraft] = useState(() => policyDraft(policy));
  const [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(null), [notice, setNotice] = useState("");
  const formRef = useRef(null), saveKey = useRef(operationKey()), publishKey = useRef(operationKey());
  const immutable = Boolean(record._id && record.status !== "DRAFT"), editable = canEdit && !immutable;
  const set = (key, value) => {
    setDraft((old) => ({ ...old, [key]: value })); setError(null); setNotice("");
    if (key !== "reason") setDirty(true);
    saveKey.current = operationKey(); publishKey.current = operationKey();
  };
  const focusError = (failure) => {
    setError(failure);
    const element = formRef.current?.elements.namedItem(failure.field);
    element?.focus?.(); element?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  };
  const run = async (publish) => {
    if (busy || immutable || (publish ? !canPublish : !editable)) return;
    if (!formRef.current?.reportValidity()) return;
    setBusy(true); setError(null); setNotice("");
    try {
      if (publish) {
        if (draft.reason.trim().length < 4) throw Object.assign(new Error("Enter an audit reason with at least four characters."), { field: "reason" });
        if (!record._id || dirty) throw new Error("Save the draft changes before publishing this version.");
        if (!record.legalConfigured) throw new Error("Verify the business and legal details and save the draft first.");
        await ridePlansApi.publishPolicy(record._id, { reason: draft.reason.trim(), idempotencyKey: publishKey.current });
        onSaved(); onClose();
      } else {
        const payload = policyPayload(draft, record);
        const result = await ridePlansApi.savePolicy({ ...payload, idempotencyKey: saveKey.current }, record._id);
        setRecord(result.data); setDraft({ ...policyDraft(result.data), reason: draft.reason }); setDirty(false);
        saveKey.current = operationKey(); setNotice("Draft saved. Review the saved text and publish when it is verified."); onSaved();
      }
    } catch (failure) { focusError(failure); } finally { setBusy(false); }
  };
  const fieldError = (key) => error?.field === key ? error.message : undefined;
  const footer = <div className="flex flex-wrap justify-end gap-3">
    <div className="flex flex-wrap gap-2">{editable && <Button variant="outline" disabled={busy} onClick={() => run(false)}>{busy ? "Working…" : "Save policy draft"}</Button>}
      {!immutable && canPublish && <Button disabled={busy || !record._id || dirty || !record.legalConfigured} onClick={() => run(true)}>Publish saved policy</Button>}</div>
  </div>;
  return <EditorDialog open title={record._id ? `${record.title || "Policy"} · version ${record.version}` : "New policy draft"}
    help="Create a complete customer document, save the draft, verify the business details, then publish the saved version. Published versions stay unchanged for existing purchases."
    dirty={dirty} busy={busy} onClose={onClose} footer={footer}>
    <Failure error={error} />{notice && <p role="status" className="rounded-lg border border-border bg-muted p-3 text-sm">{notice}</p>}
    <div className="flex flex-wrap items-center gap-3"><StatusBadge value={record.status || "DRAFT"} /><RequiredNote />{record.effectiveAt && <span className="text-xs text-muted-foreground">Effective {dateLabel(record.effectiveAt)} IST</span>}</div>
    {immutable && <p className="text-sm text-muted-foreground">This version is read-only. Create a new version from the policy list to change future terms.</p>}
    <form ref={formRef} onSubmit={(event) => { event.preventDefault(); void run(false); }} onInvalidCapture={(event) => setError({ field: event.target.name, message: event.target.validationMessage })}>
      <Panel title="Document details"><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Choice label="Policy type" name="type" required help="Choose which customer document this is. Example: Ride Pack terms. The selected type is used when linking this document to a product."
          value={draft.type} disabled={!editable} options={POLICY_OPTIONS.some((option) => option.value === draft.type) ? POLICY_OPTIONS : [...POLICY_OPTIONS, { value: draft.type, label: `Existing type: ${draft.type}` }]} error={fieldError("type")} onChange={(value) => set("type", value)} />
        <Field label="Policy version" name="version" required help="Enter a unique revision for this policy type and language, for example 2026-11-v1. A published version cannot be edited."
          value={draft.version} disabled={!editable} error={fieldError("version")} onChange={(event) => set("version", event.target.value)} />
        <Choice label="Language" name="locale" required help="Choose the language of the actual text. Selecting Hindi does not translate English text."
          value={draft.locale} disabled={!editable} options={[{ value: "en", label: "English" }, { value: "hi", label: "Hindi" }, ...(!["en", "hi"].includes(draft.locale) ? [{ value: draft.locale, label: draft.locale }] : [])]} error={fieldError("locale")} onChange={(value) => set("locale", value)} />
        <Field label="Document title" name="title" optional help="Customer-facing heading, for example Ride Pack terms and conditions."
          value={draft.title} disabled={!editable} onChange={(event) => set("title", event.target.value)} />
        <Field label="Effective from (IST)" name="effectiveAt" type="datetime-local" step="1" optional help="Leave blank to become effective when published, or choose an India Standard Time date/time. This does not extend any purchased pack."
          value={draft.effectiveAt} disabled={!editable} error={fieldError("effectiveAt")} onChange={(event) => set("effectiveAt", event.target.value)} />
      </div></Panel>
      <div className="mt-5 grid gap-5 lg:grid-cols-2"><Panel title="Customer policy text">
        <Field label="Complete policy text" required error={fieldError("body")} help="Write the complete approved customer terms in plain text. Replace template placeholders. Scripts and HTML are not rendered. Maximum 150,000 characters.">
          <textarea name="body" required maxLength={150000} disabled={!editable} value={draft.body} onChange={(event) => set("body", event.target.value)}
            aria-invalid={Boolean(fieldError("body"))} className="min-h-72 w-full rounded-md border border-border bg-background p-3 text-sm leading-6" />
        </Field>
      </Panel><Panel title="Customer preview"><h3 className="break-words font-semibold">{draft.title || "Your document title"}</h3><p className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-6">{draft.body || "Your policy text will appear here."}</p></Panel></div>
      {draft.type === "cancellation" && <Panel title="Supported cancellation terms"><p className="text-sm">Eligible cancellation fee: ₹59 per leg (₹50 + ₹9 GST). Cutoff: 30 minutes before the passenger pickup. Funding-specific refund and credit rules still apply.</p>
        <p className="text-xs text-muted-foreground">These are the current checkout rules, not editable policy settings. Saving this cancellation draft links those same structured values; policy text must accurately explain them.</p>
        {record.rules && (record.rules.feePaise !== 5900 || record.rules.cutoffMinutes !== 30) && <p className="text-sm text-destructive">The stored rule values differ. An explicit draft save will align them with the supported fee and cutoff.</p>}
      </Panel>}
      <div className="mt-5 space-y-4"><Toggle label="Business identity, contacts and legal details verified" publicationRequired checked={draft.legalConfigured} disabled={!editable}
        help="Confirm only after the actual business owner has verified the text, contact details and legal facts. Required for publication; a draft can remain unverified."
        onChange={(value) => set("legalConfigured", value)} />
        {!immutable && (editable || canPublish) && <Field label="Reason / audit note" name="reason" required minLength={4} maxLength={1000} value={draft.reason} error={fieldError("reason")}
          help="Explain this save or publication, for example Update approved support contact details. Enter 4–1,000 characters. This is stored in the audit trail."
          onChange={(event) => set("reason", event.target.value)} />}
      </div>
    </form>
    {record.rules && Object.keys(record.rules).length > 0 && <details className="rounded-lg border border-border p-3"><summary className="cursor-pointer text-sm text-muted-foreground">Existing structured policy metadata</summary><p className="mt-2 text-xs text-muted-foreground">Additional stored rule keys are preserved. They do not enable new checkout behavior.</p><pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(record.rules, null, 2)}</pre></details>}
  </EditorDialog>;
}
