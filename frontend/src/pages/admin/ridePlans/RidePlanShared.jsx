import { cloneElement, isValidElement, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Layers, Activity, CalendarClock, BarChart3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errorText, money, dateLabel } from "./ridePlanAdapters";
import { FieldHelp } from "./FieldHelp";
export { FieldHelp } from "./FieldHelp";

export function Field({ label, children, help, required, publicationRequired, optional, error, hint, ...props }) {
  const generatedId = useId(), [invalid, setInvalid] = useState("");
  const id = props.id || props.name || generatedId, problem = error || invalid;
  const controlProps = { id, name: props.name, required, "aria-required": required || undefined, "aria-invalid": Boolean(problem), "aria-describedby": problem ? `${id}-error` : hint ? `${id}-hint` : undefined,
    onInvalid: (event) => { setInvalid(event.target.validationMessage); props.onInvalid?.(event); } };
  const control = children && isValidElement(children) ? cloneElement(children, { ...controlProps, ...children.props, onChange: (event) => { setInvalid(''); children.props.onChange?.(event); } }) : <Input {...props} {...controlProps} onChange={(event) => { setInvalid(""); props.onChange?.(event); }} />;
  return <div className="min-w-0 space-y-1.5 text-sm"><div className="flex min-h-8 items-center justify-between gap-2"><label htmlFor={id} className="font-medium">{label}{required || publicationRequired ? <><span aria-hidden="true" className="ml-1 text-destructive">*</span>{publicationRequired && !required ? <span className="ml-1 text-xs font-normal text-muted-foreground">(to publish)</span> : <span className="sr-only"> required</span>}</> : optional ? <span className="ml-1 text-xs font-normal text-muted-foreground">(optional)</span> : null}</label><FieldHelp label={label}>{help}</FieldHelp></div>
    {control}{hint && <p id={`${id}-hint`} className="text-xs leading-5 text-muted-foreground">{hint}</p>}{problem && <p role="alert" id={`${id}-error`} className="text-xs text-destructive">{problem}</p>}
  </div>;
}
export const JsonField = ({ label, value, onChange, disabled = false }) => <Field label={label}><textarea disabled={disabled} className="min-h-28 w-full rounded-md border border-border bg-background p-3 font-mono text-xs" value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} /></Field>;
export const Choice = ({ label, value, onChange, options, disabled, ...props }) => <Field label={label} {...props}><select disabled={disabled} className="min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3" value={value} onChange={(e) => onChange(e.target.value)}>{options.map((option) => <option key={typeof option === "object" ? option.value : option} value={typeof option === "object" ? option.value : option}>{option.label || option}</option>)}</select></Field>;
export const Toggle = ({ label, checked, onChange, disabled, help, required, error, ...props }) => <Field label={label} help={help} required={required} error={error} {...props}><input disabled={disabled} className="size-5 accent-primary" type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /></Field>;
export const RequiredNote = () => <p className="text-xs text-muted-foreground"><span className="text-destructive">*</span> Required fields. Publication checks are shown separately before publishing.</p>;
export const friendly = (value) => String(value ?? "—").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
export const StatusBadge = ({ value }) => {
  const v = String(value || '').toUpperCase();
  let colorStyles = "border-border bg-muted text-foreground";
  if (['FAILED', 'FULFILMENT_FAILED', 'MANUAL_REVIEW', 'DEAD_LETTER'].includes(v)) {
    colorStyles = "border-destructive/30 bg-destructive/10 text-destructive";
  } else if (['PUBLISHED', 'ACTIVE', 'CONFIRMED', 'COMPLETED'].includes(v)) {
    colorStyles = "border-emerald-200 bg-emerald-50 text-emerald-700 font-semibold";
  } else if (v === 'DRAFT') {
    colorStyles = "border-amber-200 bg-amber-50 text-amber-700 font-semibold";
  } else if (['PAUSED', 'PENDING'].includes(v)) {
    colorStyles = "border-orange-200 bg-orange-50 text-orange-700 font-semibold";
  } else if (['ARCHIVED', 'CANCELLED'].includes(v)) {
    colorStyles = "border-slate-200 bg-slate-100 text-slate-600";
  }
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs ${colorStyles}`}>{friendly(value)}</span>;
};
export const Failure = ({ error }) => error ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{errorText(error)}</p> : null;
export const Empty = ({ loading, children = "No records found." }) => <p role="status" className="p-6 text-sm text-muted-foreground">{loading ? "Loading…" : children}</p>;
export const Panel = ({ title, children, className = "" }) => <section className={`space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5 ${className}`}>{title && <h2 className="text-lg font-semibold">{title}</h2>}{children}</section>;
export function RidePlanNav() {
  const location = useLocation();
  const tabs = [
    { path: "products", title: "Ride products", icon: Layers },
    { path: "operations", title: "Purchases & rides", icon: Activity },
    { path: "policies", title: "Policies & calendars", icon: CalendarClock },
    { path: "reports", title: "Reports & readiness", icon: BarChart3 },
  ];
  return (
    <nav aria-label="Ride plan administration" className="flex flex-wrap items-center gap-2 border-b border-border/60 pb-3">
      {tabs.map(({ path, title, icon: Icon }) => {
        const active = location.pathname.includes(`/ride-plans/${path}`);
        return (
          <Button
            key={path}
            asChild
            size="sm"
            className={
              active
                ? "bg-[#003152] text-white hover:bg-[#00253e] shadow-sm font-semibold border-transparent"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 shadow-none font-normal"
            }
            variant={active ? "default" : "outline"}
          >
            <Link to={`/dashboard/ride-plans/${path}`} className="flex items-center gap-2">
              <Icon className={`size-4 ${active ? "text-white" : "text-slate-500"}`} />
              <span>{title}</span>
            </Link>
          </Button>
        );
      })}
    </nav>
  );
}
export function RecordSummary({ value }) {
  if (value == null) return <span className="text-muted-foreground">—</span>;
  if (Array.isArray(value)) return value.length ? <div className="space-y-3">{value.map((row, index) => <div className="min-w-0 rounded-lg border p-3" key={row?._id || index}><RecordSummary value={row} /></div>)}</div> : <p className="text-sm text-muted-foreground">No records.</p>;
  if (typeof value !== "object") return <span className="break-words text-sm">{typeof value === "boolean" ? value ? "Yes" : "No" : String(value)}</span>;
  return <dl className="grid min-w-0 gap-3 text-sm sm:grid-cols-2">{Object.entries(value).filter(([key]) => !['__v', 'qrCodeHash', 'idempotencyKey'].includes(key)).map(([key, item]) => <div key={key} className={`min-w-0 ${item && typeof item === 'object' ? 'sm:col-span-2' : ''}`}><dt className="mb-1 text-xs font-medium text-muted-foreground">{friendly(key === '_id' ? 'Record ID' : key.replace(/Paise$/, ' (₹)'))}</dt><dd className="min-w-0 break-words">{item && typeof item === 'object' ? <details className="rounded border p-2"><summary className="cursor-pointer">View {friendly(key)}</summary><div className="mt-3"><RecordSummary value={item} /></div></details> : /Paise$/.test(key) && typeof item === 'number' ? money(item) : /(?:At|From|Until|Expiry)$/.test(key) && item && Number.isFinite(Date.parse(item)) ? dateLabel(item) : <RecordSummary value={item} />}</dd></div>)}</dl>;
}
export function EditorDialog({ open, onClose, title, help = "Review the fields and save explicitly. Existing purchased terms are preserved.", children, footer, dirty = false, busy = false }) {
  const [confirmClose, setConfirmClose] = useState(false), closePrompt = useRef(null);
  useEffect(() => { if (confirmClose) { closePrompt.current?.focus(); closePrompt.current?.scrollIntoView({ block: 'nearest' }); } }, [confirmClose]);
  const close = () => { if (!busy) dirty ? setConfirmClose(true) : onClose(); };
  return <Dialog open={open} onOpenChange={(value) => !value && close()}><DialogContent className="flex max-h-[94dvh] w-[calc(100vw-1.5rem)] max-w-[1320px] flex-col gap-0 overflow-hidden p-0 sm:max-w-[1320px]" aria-busy={busy}>
    <DialogHeader className="shrink-0 border-b px-5 py-4 pr-14 sm:px-7"><div className="flex items-center justify-between gap-3"><DialogTitle className="text-left text-xl">{title}</DialogTitle><FieldHelp label="Form guide">{help}</FieldHelp></div><DialogDescription className="line-clamp-2 text-left sm:line-clamp-none">{help}</DialogDescription></DialogHeader>
    <div className="min-h-0 space-y-5 overflow-y-auto overscroll-contain p-5 sm:p-7">{confirmClose && <div role="alert" ref={closePrompt} tabIndex={-1} className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3"><p className="mr-auto text-sm">You have unsaved changes. Discard them?</p><Button variant="outline" type="button" onClick={() => setConfirmClose(false)}>Keep editing</Button><Button variant="destructive" type="button" onClick={onClose}>Discard changes</Button></div>}{children}</div>
    {footer && <div className="shrink-0 border-t bg-background px-5 py-4 sm:px-7">{footer}</div>}
  </DialogContent></Dialog>;
}
