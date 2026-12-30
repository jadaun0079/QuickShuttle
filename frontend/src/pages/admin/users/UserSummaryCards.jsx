import { ArrowDownToLine, Layers, UsersRound, Wallet } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { balanceAmount } from './UserPlanBalances'
import { currentMonth } from './userFilterUtils'

const quantity = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

function SummaryCard({ icon: Icon, label, value, detail, pending = false }) {
  return <Card className="min-w-0 gap-0 rounded-2xl bg-card py-0 shadow-sm">
    <CardContent className="flex items-start gap-3 p-3 sm:p-4">
      <span className="shrink-0 rounded-xl bg-primary/10 p-2.5 text-primary"><Icon className="h-5 w-5" /></span>
      <div className="min-w-0"><p className="text-xs font-medium text-muted-foreground">{label}</p><p aria-busy={pending} className="mt-1 break-words text-xl font-bold tabular-nums sm:text-2xl">{pending ? '…' : value}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{detail}</p></div>
    </CardContent>
  </Card>
}

export function UserSummaryCards({ summary, month, onMonthChange, report, loading, onRetry, awaitingPayments }) {
  const pending = loading || !report.data && !report.error
  const amount = value => report.error ? '—' : balanceAmount(value)
  const current = value => awaitingPayments ? '—' : value
  return <section className="space-y-3" aria-label="User and refund summary">
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <SummaryCard icon={UsersRound} label="Matching users" value={current(summary.total.toLocaleString('en-IN'))} detail={awaitingPayments ? 'Waiting for payment totals' : `${summary.active} active · ${summary.total - summary.active} inactive`} pending={loading} />
      <SummaryCard icon={Wallet} label="Current wallet balance" value={current(balanceAmount(summary.wallet))} detail="Total balance of matching users" pending={loading} />
      <SummaryCard icon={Layers} label="Current unused plan value" value={current(balanceAmount(summary.planValue))} detail={awaitingPayments ? 'Waiting for payment totals' : `${quantity(summary.planHolders, 'plan holder')}${summary.review ? ` · ${summary.review} excluded for review` : ''}`} pending={loading} />
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 px-1">
      <div><h2 className="text-sm font-semibold">Manual refunds</h2><p className="mt-0.5 text-xs text-muted-foreground">For matching users · recorded date (IST)</p></div>
      <div className="flex max-w-full flex-wrap items-center gap-2">
        <Input type="month" aria-label="Refund month" min="2000-01" max="2199-12" value={month === 'all' ? '' : month} onChange={event => { if (/^(?:20|21)\d{2}-(?:0[1-9]|1[0-2])$/.test(event.target.value)) onMonthChange(event.target.value) }} className="w-48 bg-card" />
        <Button size="sm" variant={month === 'all' ? 'default' : 'outline'} onClick={() => onMonthChange(month === 'all' ? currentMonth() : 'all')}>{month === 'all' ? 'All time ✓' : 'All time'}</Button>
      </div>
    </div>
    {report.error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive">{report.error}<Button size="sm" variant="outline" onClick={onRetry}>Retry totals</Button></div>}
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="manual-refund-cards">
      <SummaryCard icon={ArrowDownToLine} label="Total paid manually" value={amount(summary.walletPaid + summary.planPaid)} detail={report.data ? `${quantity(summary.paidUsers, 'user')} paid` : 'Payment records'} pending={pending} />
      <SummaryCard icon={Wallet} label="Wallet cleared manually" value={amount(summary.walletPaid)} detail={report.data ? quantity(summary.walletRecords, 'wallet payment') : 'Wallet payments'} pending={pending} />
      <SummaryCard icon={Layers} label="Plan value settled manually" value={amount(summary.planPaid)} detail={report.data ? `${summary.planRecords} plan payments / closures` : 'Ride Packs & Flexi Passes'} pending={pending} />
    </div>
  </section>
}
