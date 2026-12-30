import { useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { Switch } from "@/components/ui/switch";
import { ridePlansApi } from "@/lib/api";

export function RideEligibilityToggle({ record, kind, canEdit, onSaved, label = "Ride Packs" }) {
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const isRoute = kind === "route";
  const enabled = isRoute ? record.ridePlanEligible === true
    : record.ridePlanService?.enabled === true && record.routeId?.ridePlanEligible === true;
  const change = async (next) => {
    if (!canEdit || pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const response = await (isRoute ? ridePlansApi.setRouteEligibility : ridePlansApi.setServiceEligibility)(record._id, next);
      if (!response.success) throw new Error(response.message || "Unable to update Ride Packs.");
      onSaved(response.data);
      if (response.data.warnings?.length) toast(response.data.warnings.join(" "), { duration: 7000 });
      else toast.success(`Ride Packs ${next ? "enabled" : "disabled"}.`);
    } catch (error) {
      toast.error(error.message || "Unable to update Ride Packs.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const hint = isRoute
    ? "Enable this route and its existing enabled upcoming/recurring trips for eligible packs. Off pauses new pack bookings on this route."
    : "Enable this trip and its route for eligible packs. Saved settings and plan coverage still apply.";
  return <div className="inline-flex min-h-10 items-center gap-2 text-xs" title={canEdit ? hint : "Ride catalogue edit permission required"}
    onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
    <Switch checked={enabled} disabled={!canEdit || busy} onCheckedChange={change}
      aria-label={`${label} for ${record.routeName || record._id}`} aria-busy={busy} />
    <span className="text-muted-foreground" aria-live="polite">{busy ? "Saving…" : label}</span>
  </div>;
}
