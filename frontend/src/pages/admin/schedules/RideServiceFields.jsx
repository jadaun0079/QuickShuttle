import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRidePlanAccess } from "../ridePlans/useRidePlanAccess";

export function RideServiceFields({ value = {}, onChange }) {
  const access = useRidePlanAccess();
  const disabled = !access.can("ride_catalogue_edit");
  const set = (key, next) => onChange({ timezone: "Asia/Kolkata", ...value, [key]: next });
  return <fieldset className="mt-4 space-y-3 rounded-lg border border-border p-3"><legend className="px-1 text-xs font-semibold">Ride plan service eligibility</legend>
    <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" disabled={disabled} checked={value.enabled === true} onChange={(e) => set("enabled", e.target.checked)} />Offer this service for published V2 products</label>
    {value.enabled && <div className="grid gap-3 sm:grid-cols-3">{[["cityId", "City ID"], ["serviceCategory", "Service category"], ["shiftKey", "Authoritative shift key"]].map(([key, label]) => <div className="space-y-1" key={key}><Label className="text-xs">{label}</Label><Input disabled={disabled} value={value[key] || ""} onChange={(e) => set(key, e.target.value)} /></div>)}</div>}
    <p className="text-xs text-muted-foreground">Timezone: Asia/Kolkata. Configure return eligibility and shift independently. A route must also be eligible; sales stay disabled until published product and release readiness checks pass.</p>
  </fieldset>;
}
