import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ridePlansApi } from "@/lib/api";
import { Choice, EditorDialog, Failure, Field, Panel, RequiredNote, StatusBadge } from "./RidePlanShared";
import { operationKey } from "./ridePlanAdapters";
import { calendarDraft, calendarPayload } from "./policyFormAdapters";

export function ServiceCalendarEditor({ calendar, canEdit, onClose, onSaved }) {
  const [record, setRecord] = useState(calendar || {}), [draft, setDraft] = useState(() => calendarDraft(calendar));
  const [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(null), [notice, setNotice] = useState("");
  const formRef = useRef(null), commandKey = useRef(operationKey());
  const immutable = Boolean(record._id && record.status !== "DRAFT"), editable = canEdit && !immutable;
  const set = (field, value) => {
    setDraft((old) => ({ ...old, [field]: value })); setError(null); setNotice("");
    if (field !== "reason") setDirty(true);
    commandKey.current = operationKey();
  };
  const shift = (index, key, value) => set("shifts", draft.shifts.map((item, at) => at === index ? { ...item, [key]: value } : item));
  const fieldError = (field) => error?.field === field ? error.message : undefined;
  const run = async (publish) => {
    if (busy || !editable || !formRef.current?.reportValidity()) return;
    setBusy(true); setError(null); setNotice("");
    try {
      if (publish && (!record._id || dirty)) throw new Error("Save the calendar draft before publishing its reviewed revision.");
      const payload = calendarPayload(draft, publish ? "PUBLISHED" : "DRAFT");
      const response = await ridePlansApi.saveCalendar({ ...payload, idempotencyKey: commandKey.current }, record._id);
      setRecord(response.data); setDraft({ ...calendarDraft(response.data), reason: draft.reason }); setDirty(false);
      commandKey.current = operationKey(); onSaved();
      if (publish) onClose(); else setNotice("Calendar draft saved. Review its shift names and holiday dates, then publish this revision.");
    } catch (failure) {
      setError(failure);
      const element = formRef.current?.elements.namedItem(failure.field);
      element?.focus?.(); element?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    } finally { setBusy(false); }
  };
  const footer = <div className="flex flex-wrap justify-end gap-3">
    {editable && <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={() => run(false)}>{busy ? "Working…" : "Save calendar draft"}</Button>
      <Button disabled={busy || !record._id || dirty} onClick={() => run(true)}>Publish saved calendar</Button></div>}
  </div>;
  return <EditorDialog open title={record._id ? `${record.code} · calendar version ${record.version}` : "New operating calendar"}
    help="Name the operating calendar, enter its service shifts and holiday dates, save the draft, then publish the reviewed revision. Link its code to the appropriate Flexi product. Published revisions cannot be edited."
    dirty={dirty} busy={busy} onClose={onClose} footer={footer}>
    <Failure error={error} />{notice && <p role="status" className="rounded-lg border border-border bg-muted p-3 text-sm">{notice}</p>}
    <div className="flex flex-wrap items-center gap-3"><StatusBadge value={record.status || "DRAFT"} /><RequiredNote /></div>
    {immutable && <p className="text-sm text-muted-foreground">Published calendars are read-only. Create the next revision from the list to change future calendar builds.</p>}
    <form ref={formRef} onSubmit={(event) => { event.preventDefault(); void run(false); }} onInvalidCapture={(event) => setError({ field: event.target.name, message: event.target.validationMessage })} className="space-y-5">
      <Panel title="Calendar identity"><div className="grid gap-4 md:grid-cols-3">
        <Field label="Calendar code" name="code" required value={draft.code} disabled={!editable} error={fieldError("code")}
          help="Stable calendar identifier linked to Flexi products. Example: GURUGRAM_COMMUTE. Keep the same code when creating its next revision." onChange={(event) => set("code", event.target.value)} />
        <Field label="Revision" name="version" required type="number" min="1" step="1" value={draft.version} disabled={!editable} error={fieldError("version")}
          help="Positive whole-number revision, unique for this code. Example: version 2 replaces version 1 for future calendar builds; existing purchased calendars stay unchanged." onChange={(event) => set("version", event.target.value)} />
        <Choice label="Service timezone" name="timezone" required value={draft.timezone} disabled={!editable} error={fieldError("timezone")}
          options={[{ value: "Asia/Kolkata", label: "India Standard Time" }, ...(draft.timezone !== "Asia/Kolkata" ? [{ value: draft.timezone, label: `Unsupported: ${draft.timezone}` }] : [])]} onChange={(value) => set("timezone", value)}
          help="All holiday dates use India Standard Time. Only Asia/Kolkata is supported by the current ride-plan engine." />
      </div></Panel>
      <div className="grid gap-5 lg:grid-cols-2"><Panel title="Named service shifts">
        <p className="text-sm text-muted-foreground">Use genuine operating slots such as MORNING and EVENING. Time ranges describe a shift; they do not automatically assign a schedule or override its authoritative shift.</p>
        {draft.shifts.map((item, index) => <div key={index} className="space-y-3 rounded-lg border border-border p-3">
          <div className="grid gap-3 sm:grid-cols-3"><Field label="Shift name" name={`shift-${index}-key`} required value={item.key} disabled={!editable} error={fieldError(`shift-${index}-key`)}
            help="Business service slot used by the actual schedule/journey. Example: MORNING. A direction label such as Return is not a substitute for its genuine shift." onChange={(event) => shift(index, "key", event.target.value)} />
            <Field label="Starts (IST)" name={`shift-${index}-startTime`} type="time" optional value={item.startTime || ""} disabled={!editable} error={fieldError(`shift-${index}-startTime`)}
              help="Optional descriptive start time for this shift, for example 06:00. It does not automatically classify journey shifts." onChange={(event) => shift(index, "startTime", event.target.value)} />
            <Field label="Ends (IST)" name={`shift-${index}-endTime`} type="time" optional value={item.endTime || ""} disabled={!editable} error={fieldError(`shift-${index}-endTime`)}
              help="Optional descriptive end time. Overnight ranges are allowed; actual trip timing remains on its schedule/journey." onChange={(event) => shift(index, "endTime", event.target.value)} />
          </div>{editable && <Button type="button" size="sm" variant="outline" disabled={draft.shifts.length === 1} aria-label={`Remove shift ${index + 1}`} onClick={() => set("shifts", draft.shifts.filter((_, at) => at !== index))}>Remove shift</Button>}
        </div>)}
        {editable && <Button type="button" variant="outline" onClick={() => set("shifts", [...draft.shifts, { key: "", startTime: "", endTime: "" }])}>Add service shift</Button>}
      </Panel><Panel title="Holiday dates">
        <p className="text-sm text-muted-foreground">Selected outbound operating dates are skipped while building a new Flexi calendar. A shifted return date is not independently holiday-filtered. Existing purchased rides are not cancelled or extended by this list.</p>
        {!draft.holidays.length && <p className="rounded-lg bg-muted p-3 text-sm">No holiday dates added. This does not mean every weekday has a scheduled service.</p>}
        {draft.holidays.map((date, index) => <div key={index} className="flex items-end gap-2"><div className="min-w-0 flex-1"><Field label={`Holiday ${index + 1}`} name={`holiday-${index}`} required type="date" value={date} disabled={!editable} error={fieldError(`holiday-${index}`)}
          help="Choose the actual local holiday date. Example: 25 December. Remove an unused row instead of leaving it blank." onChange={(event) => set("holidays", draft.holidays.map((value, at) => at === index ? event.target.value : value))} /></div>
          {editable && <Button type="button" variant="outline" aria-label={`Remove holiday ${index + 1}`} onClick={() => set("holidays", draft.holidays.filter((_, at) => at !== index))}>Remove</Button>}
        </div>)}
        {editable && <Button type="button" variant="outline" onClick={() => set("holidays", [...draft.holidays, ""])}>Add holiday date</Button>}
      </Panel></div>
      {editable && <Field label="Reason / audit note" name="reason" required minLength={4} maxLength={1000} value={draft.reason} error={fieldError("reason")}
        help="Explain this revision or publication, for example Add approved winter holiday dates. Enter 4–1,000 characters; the reason is recorded in the audit trail." onChange={(event) => set("reason", event.target.value)} />}
    </form>
  </EditorDialog>;
}
