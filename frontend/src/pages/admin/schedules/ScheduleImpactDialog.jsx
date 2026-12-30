import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function ScheduleImpactDialog({ impact, busy, onConfirm, onClose }) {
  if (!impact) return null;
  return <Dialog open onOpenChange={(open) => !open && !busy && onClose()}><DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>Review affected reservations</DialogTitle></DialogHeader>
    <dl className="grid grid-cols-2 gap-3 text-sm">{[["Affected bookings", impact.affectedBookings], ["Legacy passes", impact.legacyPasses], ["V2 reservations", impact.v2Reservations], ["Notifications", impact.notificationCount]].map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-semibold">{Array.isArray(value) ? value.length : value ?? 0}</dd></div>)}</dl>
    {impact.materialPickupChange && <p className="text-sm">This is a material pickup change. Eligible passengers receive the server-defined operator remedy without a passenger cancellation fee.</p>}
    {!!impact.incompatibilities?.length && <ul className="list-disc space-y-2 pl-5 text-sm text-destructive">{impact.incompatibilities.map((item, index) => <li key={index}>{typeof item === "string" ? item : item.message || JSON.stringify(item)}</li>)}</ul>}
    {!!impact.remedies?.length && <pre className="overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs">{JSON.stringify(impact.remedies, null, 2)}</pre>}
    <p className="text-xs text-muted-foreground">The server checks the dated assignment and compatibility again before saving. Existing paid passes keep their original identities and terms.</p>
    <div className="flex flex-wrap gap-2"><Button disabled={busy || !impact.safeToApply} onClick={onConfirm}>{busy ? "Applying…" : "Apply reviewed change"}</Button><Button disabled={busy} variant="outline" onClick={onClose}>Back to editing</Button></div>
  </DialogContent></Dialog>;
}
