import { useEffect, useState } from "react";
import { Field, Toggle } from "../ridePlans/RidePlanShared";
import { useRidePlanAccess } from "../ridePlans/useRidePlanAccess";
import { ridePlansApi } from "@/lib/api";
import { Ticket } from "lucide-react";

export function RouteRidePlanFields({ enabled, onEnabledChange, value, onChange, disabled: saving }) {
  const access = useRidePlanAccess();
  const disabled = saving || !access.can("ride_catalogue_edit");
  const set = (key, next) => onChange((old) => ({ ...old, [key]: next }));
  const tax = value.ridePlanFareTax || {};
  const setTax = (key, next) => onChange((old) => ({ ...old, ridePlanFareTax: { ...(old.ridePlanFareTax || {}), [key]: next } }));

  const [products, setProducts] = useState([]);
  const [selectedPlanId, setSelectedPlanId] = useState("");

  useEffect(() => {
    let active = true;
    ridePlansApi.products({ limit: 50 })
      .then((res) => {
        if (!active) return;
        const items = res?.data?.items || res?.data?.products || [];
        setProducts(items);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const applyPlanTax = (planId) => {
    setSelectedPlanId(planId);
    const plan = products.find((p) => p._id === planId);
    if (!plan) return;
    const planTax = plan.price?.tax || (plan.configuredPrices && plan.configuredPrices[0]?.tax);
    if (!planTax) return;

    onChange((old) => ({
      ...old,
      ridePlanFareTax: {
        ...(old.ridePlanFareTax || {}),
        rateBps: planTax.rateBps ?? 1800,
        code: planTax.code || "",
        configured: planTax.configured !== false,
        inclusive: planTax.inclusive !== false,
      },
      ...(!old.ridePlanCategory && plan.rules?.category ? { ridePlanCategory: plan.rules.category } : {}),
      ...(!old.ridePlanCategory && plan.productFamily === "RIDE_PACK" ? { ridePlanCategory: "COMMUTE" } : {}),
    }));
  };

  const taxPercent = tax.rateBps != null && tax.rateBps !== "" ? String(Number(tax.rateBps) / 100) : "";

  const handlePercentChange = (val) => {
    if (val === "") {
      setTax("rateBps", "");
      return;
    }
    const num = Number(val);
    if (Number.isFinite(num)) {
      setTax("rateBps", Math.round(num * 100));
    }
  };

  return (
    <section className="min-w-0 space-y-3 rounded-2xl border border-border/80 bg-card p-4 shadow-sm [&_input[data-slot=input]]:h-11 [&_input[data-slot=input]]:rounded-xl">
      <div className="flex items-center gap-2 border-b border-border/70 pb-3"><Ticket className="h-4 w-4 text-primary" /><h3 className="text-sm font-semibold">Ride-plan coverage</h3><span className="ml-auto rounded-lg bg-muted px-2 py-1 text-[10px] font-medium text-muted-foreground">Optional</span></div>
      <Toggle disabled={disabled} label="Include this route in eligible ride-plan coverage" checked={enabled} onChange={onEnabledChange} />
      <p className="text-xs text-muted-foreground">Set coverage for commute and ride-pack plans. Plan eligibility rules still apply; route fares and fare tax are configured separately.</p>

      {enabled && (
        <>
          {products.length > 0 && (
            <div className="rounded-lg border border-dashed border-border bg-muted/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-foreground">Auto-fill tax from Ride Plan</p>
                  <p className="text-[11px] text-muted-foreground">Copy a plan’s fare tax and invoice code.</p>
                </div>
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:justify-end">
                  <select
                    value={selectedPlanId}
                    onChange={(e) => applyPlanTax(e.target.value)}
                    disabled={disabled}
                    className="h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-xs sm:max-w-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                  >
                    <option value="">Choose plan to copy tax…</option>
                    {products.map((p) => {
                      const t = p.price?.tax || (p.configuredPrices && p.configuredPrices[0]?.tax);
                      const rate = t?.rateBps != null ? `${t.rateBps / 100}%` : "No tax";
                      return (
                        <option key={p._id} value={p._id}>
                          {p.name} ({rate} {t?.code ? `· ${t.code}` : ""})
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>
            </div>
          )}

          <div className="grid min-w-0 items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_144px_180px]">
            <Field label="Ride-plan city ID" disabled={disabled} value={value.ridePlanCityId || ""} onChange={(e) => set("ridePlanCityId", e.target.value)} placeholder="e.g. NOIDA, GURUGRAM" help="Matches city-specific plans. Blank matches all-eligible plans." />
            <Field label="Ride-plan service category" disabled={disabled} value={value.ridePlanCategory || ""} onChange={(e) => set("ridePlanCategory", e.target.value)} placeholder="e.g. COMMUTE" help="Matches plan category like COMMUTE." />

            <Field
              label="Fare tax rate (%)"
              type="number"
              step="0.01"
              min="0"
              max="100"
              disabled={disabled}
              value={taxPercent}
              onChange={(e) => handlePercentChange(e.target.value)}
              placeholder="e.g. 18 for 18%"
              help="Enter percentage (e.g. 18 for 18% GST = 1800 bps, 5 for 5% = 500 bps). Auto-converts to basis points."
            />

            <Field
              label="Fare-tax invoice code"
              disabled={disabled}
              value={tax.code || ""}
              onChange={(e) => setTax("code", e.target.value)}
              placeholder="e.g. 996412 or invoice code"
              help="Accounting GST / SAC code from your plan."
            />
          </div>

          <Toggle disabled={disabled} label="Fare-tax setup verified" checked={tax.configured === true} onChange={(v) => setTax("configured", v)} help="Confirms that the tax rate and code have been verified." />
          <Toggle disabled={disabled} label="Route fare includes configured tax" checked={tax.inclusive !== false} onChange={(v) => setTax("inclusive", v)} help="Route fares are inclusive of this tax rate." />
        </>
      )}
    </section>
  );
}
