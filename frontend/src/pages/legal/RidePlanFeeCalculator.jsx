import { useEffect, useState } from "react";
import { ridePlansApi } from "@/lib/api";
import { money } from "@/pages/admin/ridePlans/ridePlanAdapters";

export function RidePlanFeeCalculator({ locale }) {
  const [policy, setPolicy] = useState(null), [error, setError] = useState(null), [amount, setAmount] = useState("");
  useEffect(() => {
    let active = true;
    ridePlansApi.publicPolicy("cancellation", { locale }).then((response) => { if (active) setPolicy(response.data); }).catch((failure) => { if (active) setError(failure); });
    return () => { active = false; };
  }, [locale]);
  const gross = Number(policy?.rules?.feePaise), cutoff = Number(policy?.rules?.cutoffMinutes);
  if (error || !Number.isSafeInteger(gross) || gross < 0 || !Number.isFinite(cutoff)) return null;
  const paid = Math.round(Number(amount) * 100), valid = amount !== "" && Number.isSafeInteger(paid) && paid >= 0;
  const fee = valid ? Math.min(paid, gross) : null;
  return <section className="space-y-3 rounded-xl border p-4"><h2 className="text-lg font-semibold">Early-cancellation example calculator</h2><p className="text-sm">Published cancellation version {policy.version}: Individual trip cancellation at least {cutoff} minutes before passenger pickup is completely free (₹0 fee) and restores the ride credit to your pack. Unused Ride Plan cancellation carries a {money(gross)} fee and refunds the remaining paid value. Once 1 or more rides are used from the plan, no plan cancellation or refund is permitted.</p><label className="grid gap-2 text-sm font-medium">Refundable plan price paid (₹)<input className="max-w-xs rounded-lg border p-3" type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>{valid && <p aria-live="polite" className="text-sm font-semibold">Plan fee retained: {money(fee)} · Estimated refund: {money(Math.max(0, paid - fee))}</p>}<p className="text-xs text-slate-500">Illustration only. Unused ride plans can be refunded minus ₹59 cancellation fee. Once any ride is used, the plan is non-refundable.</p></section>;
}
