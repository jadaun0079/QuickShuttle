import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ridePlansApi } from "@/lib/api";
import { Choice, EditorDialog, Failure, Field, Panel, RecordSummary, RequiredNote, StatusBadge, Toggle } from "./RidePlanShared";
import { dateLabel, listItems, operationKey } from "./ridePlanAdapters";
import { fieldError, focusField } from "./ridePlanFormAdapters";

export function FinancePolicyEditor({ canConfigure }) {
  const [rows, setRows] = useState([]), [draft, setDraft] = useState({ mode: "UNALLOCATED", status: "DRAFT", rules: {}, reason: "", ownerConfigured: false });
  const [preview, setPreview] = useState(null), [detail, setDetail] = useState(null), [error, setError] = useState(null), [errors, setErrors] = useState({}), [busy, setBusy] = useState(false), [cursor, setCursor] = useState(null), [loading, setLoading] = useState(false);
  const key = useRef(operationKey()), sequence = useRef(0);
  const load = useCallback(async (nextCursor = null) => {
    const request = ++sequence.current; setLoading(true);
    try { const response = await ridePlansApi.financePolicies({ cursor: nextCursor, limit: 25 }); if (request === sequence.current) { setRows((old) => nextCursor ? [...old, ...listItems(response.data)] : listItems(response.data)); setCursor(response.data?.nextCursor || null); } }
    catch (failure) { if (request === sequence.current) setError(failure); }
    finally { if (request === sequence.current) setLoading(false); }
  }, []);
  useEffect(() => { void load(); return () => { sequence.current += 1; }; }, [load]);
  const set = (field, value) => { setDraft((old) => ({ ...old, [field]: value })); setPreview(null); setErrors((old) => ({ ...old, [field]: "" })); key.current = operationKey(); };
  const run = async (save) => {
    if (busy || !canConfigure || (save && !preview)) return;
    setBusy(true); setError(null); setErrors({});
    try {
      if (draft.reason.trim().length < 4 || draft.reason.trim().length > 1000) throw fieldError("reason", "Enter a finance-policy reason of 4–1000 characters.");
      if (draft.status === "PUBLISHED" && !draft.ownerConfigured) throw fieldError("ownerConfigured", "Confirm that the owner approved this policy before publishing.");
      const payload = { ...draft, reason: draft.reason.trim(), idempotencyKey: key.current };
      if (save) { await ridePlansApi.saveFinancePolicy(payload); await load(); setPreview(null); key.current = operationKey(); }
      else setPreview((await ridePlansApi.financePolicyPreview(payload)).data);
    } catch (failure) { if (failure.field) { setErrors({ [failure.field]: failure.message }); focusField(`finance-${failure.field}`); } else setError(failure); }
    finally { setBusy(false); }
  };
  return <Panel title="New-product finance policy"><Failure error={error} />
    <p className="text-sm text-muted-foreground">New V2 receipts remain unallocated. This screen does not distribute driver earnings or trigger payouts. Existing legacy monthly earnings keep their existing rules.</p>
    <div className="space-y-3">{rows.length ? rows.map((row) => <div key={row._id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"><div><p className="text-sm font-medium">Finance revision {row.version} · {row.mode === "UNALLOCATED" ? "Keep receipts unallocated" : "Proposed attribution — not executable"}</p><p className="text-xs text-muted-foreground">{dateLabel(row.createdAt)}</p></div><StatusBadge value={row.status} /><Button variant="outline" size="sm" onClick={() => setDetail(row)}>View revision</Button></div>) : <p className="text-sm text-muted-foreground">No finance-policy revisions recorded.</p>}</div>
    {cursor && <Button variant="outline" disabled={busy || loading} onClick={() => load(cursor)}>Load older revisions</Button>}
    {canConfigure && <div className="space-y-4 border-t pt-4"><h3 className="font-medium">Create an immutable revision</h3><RequiredNote />
      <div className="grid gap-4 sm:grid-cols-2"><Field label="Attribution mode" value="Keep receipts unallocated" readOnly help="The only executable mode in this release. Purchase-attributed and fulfilled-ride allocation need separately implemented and verified driver/value rules and payout integration." />
        <Choice label="Revision status" required disabled={busy} value={draft.status} onChange={(value) => set("status", value)} options={[{ value: "DRAFT", label: "Save as draft" }, { value: "PUBLISHED", label: "Publish unallocated policy" }]} help="A draft records a proposal. Publishing creates a new immutable UNALLOCATED revision; it does not activate automatic payouts." />
        <div className="sm:col-span-2"><Toggle id="finance-ownerConfigured" label="Owner has reviewed and approved this policy" required={draft.status === "PUBLISHED"} disabled={busy} checked={draft.ownerConfigured} error={errors.ownerConfigured} help="Confirm genuine owner approval. This does not enable unsupported finance modes or automated payouts." onChange={(value) => set("ownerConfigured", value)} /></div>
        <div className="sm:col-span-2"><Field id="finance-reason" label="Reason for revision" required disabled={busy} maxLength="1000" value={draft.reason} error={errors.reason} onChange={(event) => set("reason", event.target.value)} help="Explain the approved finance decision and why a new revision is required. Existing revisions cannot be overwritten." /></div>
      </div>
      {preview && <div className="space-y-3 rounded-lg bg-muted p-4"><p className="text-sm font-medium">Preview: receipts remain unallocated; automated payouts are unavailable.</p>{preview.missing?.length > 0 && <ul className="list-disc pl-5 text-sm">{preview.missing.map((item) => <li key={item}>{item}</li>)}</ul>}<details><summary className="cursor-pointer text-sm">Current server-reported impact</summary><div className="mt-3"><RecordSummary value={preview.impact} /></div></details></div>}
      <div className="flex flex-wrap gap-3"><Button variant="outline" disabled={busy} onClick={() => run(false)}>Preview supported impact</Button><Button disabled={busy || !preview || Boolean(preview.missing?.length)} onClick={() => run(true)}>{busy ? "Working…" : "Create immutable policy revision"}</Button></div>
      <p className="text-xs text-muted-foreground">The server assigns the next revision number. No JSON allocation formula is needed for the supported unallocated mode.</p>
    </div>}
    {detail && <EditorDialog open onClose={() => setDetail(null)} title={`Finance revision ${detail.version}`} help="Read-only historical finance configuration. Unsupported proposed modes do not create payable driver earnings."><RecordSummary value={detail} /></EditorDialog>}
  </Panel>;
}
