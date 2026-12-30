import { Button } from '@/components/ui/button'
import { balanceAmount } from './UserPlanBalances'
import { PAYMENT_METHODS } from './walletSettlement'

export function PlanSettlementHistory({ data, page, busy, onPage }) {
  return <section className="space-y-3 border-t border-border pt-4">
    <h3 className="text-sm font-semibold">Plan payment history · {data.planSettlementSummary.count}</h3>
    {data.records?.length ? data.records.map(record => <article key={record._id} className="min-w-0 space-y-1 rounded-xl border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2"><strong className="tabular-nums">{balanceAmount(record.amountPaise)}</strong><span className="text-xs text-muted-foreground">{new Date(record.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</span></div>
      <p className="break-words font-medium">{record.planName}</p>
      <p className="text-xs text-muted-foreground">Plan cancelled · {record.usedRides} rides used · {record.remainingRides} rides closed · {record.cancelledTickets} tickets cancelled</p>
      <p className="break-all">{record.amountPaise ? `${PAYMENT_METHODS[record.method]} · ${record.paymentReference}` : 'No refund due'}</p>
      <p className="text-xs text-muted-foreground">Recorded by {record.recordedByName || 'Admin'}</p>
      <p className="break-words text-xs text-muted-foreground">{record.note}</p>
    </article>) : <p className="text-sm text-muted-foreground">No plan payments recorded.</p>}
    {data.totalPages > 1 && <div className="flex items-center justify-between gap-2"><Button type="button" variant="outline" disabled={busy || page <= 1} onClick={() => onPage(page - 1)}>Previous</Button><span className="text-xs text-muted-foreground">{page} / {data.totalPages}</span><Button type="button" variant="outline" disabled={busy || page >= data.totalPages} onClick={() => onPage(page + 1)}>Next</Button></div>}
  </section>
}
