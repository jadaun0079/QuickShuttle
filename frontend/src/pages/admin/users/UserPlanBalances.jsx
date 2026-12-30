import { useMemo, useState } from "react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"

const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 })
export const balanceAmount = (paise) => paise == null || !Number.isFinite(Number(paise)) ? "—" : currency.format(Number(paise) / 100)
const quantity = (value) => value == null ? "—" : Number(value).toLocaleString("en-IN")

export function UserPlanBalances({ user, canSettle = false, onRecordPayment }) {
  const [open, setOpen] = useState(false)
  const summary = user.ridePlanSummary
  const plans = summary?.plans || []
  const rides = useMemo(() => plans.reduce((totals, plan) => ({ used: totals.used + (plan.usedRides || 0), remaining: totals.remaining + (plan.remainingRides || 0) }), { used: 0, remaining: 0 }), [plans])
  return <>
    <div className="space-y-1">
      <p className={`font-semibold tabular-nums ${summary?.reviewRequired ? "text-muted-foreground" : "text-primary"}`}>
        {summary?.reviewRequired ? "Review required" : balanceAmount(summary?.remainingValuePaise)}
      </p>
      {plans.length > 0 && !summary.reviewRequired && <p className="text-xs text-muted-foreground">{quantity(rides.used)} used · {quantity(rides.remaining)} rides left</p>}
      {plans.length > 0 ? <Button variant="link" className="h-auto p-0 text-xs" onClick={() => setOpen(true)} aria-label={`View plans for ${user.name || "passenger"}`}>View {plans.length} {plans.length === 1 ? "plan" : "plans"}</Button> : <p className="text-xs text-muted-foreground">{summary ? "No current plans" : "Balance unavailable"}</p>}
      {canSettle && plans.some(plan => !plan.reviewRequired) && <Button variant="link" className="block h-auto p-0 text-xs" onClick={() => onRecordPayment(user)} aria-label={`Record plan payment for ${user.name || 'passenger'}`}>Record payment</Button>}
    </div>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader className="pr-5 text-left">
          <DialogTitle>{user.name || "Passenger"} · Balances</DialogTitle>
          <DialogDescription>Unused paid value for manual review. Existing cancellation and refund rules apply.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/30 p-3">
          <div><p className="text-xs text-muted-foreground">Wallet balance</p><p className="mt-1 font-bold tabular-nums">{balanceAmount(user.walletBalance == null ? null : Math.round(user.walletBalance * 100))}</p></div>
          <div><p className="text-xs text-muted-foreground">Unused plan value</p><p className="mt-1 font-bold tabular-nums">{summary?.reviewRequired ? "Review required" : balanceAmount(summary?.remainingValuePaise)}</p></div>
        </div>
        <div className="space-y-3">
          {plans.map(plan => <section key={plan.id} className="min-w-0 space-y-3 rounded-xl border border-border p-3">
            <div><h3 className="break-words text-sm font-semibold">{plan.name}</h3><p className="mt-1 text-xs capitalize text-muted-foreground">{String(plan.status || "").replaceAll("_", " ").toLowerCase()}{plan.expiresAt ? ` · Valid until ${new Date(plan.expiresAt).toLocaleDateString("en-IN")}` : ""}</p></div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              {plan.purchasedAt && <><dt className="text-muted-foreground">Purchased</dt><dd className="text-right">{new Date(plan.purchasedAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</dd></>}
              <dt className="text-muted-foreground">Paid amount</dt><dd className="text-right font-medium tabular-nums">{balanceAmount(plan.paidAmountPaise)}</dd>
              <dt className="text-muted-foreground">Total rides</dt><dd className="text-right tabular-nums">{quantity(plan.totalRides)}</dd>
              <dt className="text-muted-foreground">Used rides</dt><dd className="text-right tabular-nums">{quantity(plan.usedRides)}</dd>
              <dt className="text-muted-foreground">Remaining rides</dt><dd className="text-right tabular-nums">{quantity(plan.remainingRides)}</dd>
              {plan.reservedRides > 0 && <><dt className="text-xs text-muted-foreground">Included reserved / held</dt><dd className="text-right text-xs tabular-nums">{quantity(plan.reservedRides)}</dd></>}
              {plan.forfeitedRides > 0 && <><dt className="text-muted-foreground">Forfeited / no-show</dt><dd className="text-right tabular-nums">{quantity(plan.forfeitedRides)}</dd></>}
              {plan.refundedPaise > 0 && <><dt className="text-muted-foreground">Already refunded</dt><dd className="text-right tabular-nums">{balanceAmount(plan.refundedPaise)}</dd></>}
              {plan.pendingRefundPaise > 0 && <><dt className="text-muted-foreground">Refund processing / review</dt><dd className="text-right tabular-nums">{balanceAmount(plan.pendingRefundPaise)}</dd></>}
              <dt className="border-t border-border pt-2 font-semibold">Remaining value</dt><dd className="border-t border-border pt-2 text-right font-bold tabular-nums">{plan.reviewRequired ? "Review required" : balanceAmount(plan.remainingValuePaise)}</dd>
            </dl>
            <p className="text-xs leading-5 text-muted-foreground">{plan.reviewRequired ? "This plan needs a record check before calculating a manual settlement." : plan.valuation === "DATED_RIDE_ALLOCATIONS" ? "Based on the paid allocations of unused Flexi journeys." : "Paid price ÷ included rides × remaining paid rides, less existing refunds."}</p>
            {canSettle && !plan.reviewRequired && <Button variant="outline" className="w-full" onClick={() => { setOpen(false); onRecordPayment(user, plan.id) }}>Record payment & cancel plan</Button>}
          </section>)}
        </div>
      </DialogContent>
    </Dialog>
  </>
}
