import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { adminApi } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LoadingSpinner } from '@/common/components/LoadingSpinner'
import { balanceAmount } from './UserPlanBalances'
import { PAYMENT_METHODS, paymentKey, paymentPaise } from './walletSettlement'

const emptyForm = () => ({ amount: '', method: 'UPI', paymentReference: '', note: '' })
export function WalletSettlementDialog({ user, onClose, onSaved }) {
  const [data, setData] = useState(null), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false)
  const [error, setError] = useState(''), [page, setPage] = useState(1), [form, setForm] = useState(emptyForm)
  const pending = useRef(false), key = useRef(paymentKey()), request = useRef(0), active = useRef(true)
  const load = useCallback(async () => {
    const ticket = ++request.current
    setLoading(true); setError('')
    try {
      const response = await adminApi.getWalletSettlements(user._id, page)
      if (!response.success) throw new Error(response.message || 'Payment history could not be loaded.')
      if (active.current && ticket === request.current) setData(response.data)
    } catch (failure) { if (active.current && ticket === request.current) setError(failure.message || 'Payment history could not be loaded.') }
    finally { if (active.current && ticket === request.current) setLoading(false) }
  }, [user._id, page])
  useEffect(() => { active.current = true; void load(); return () => { active.current = false; request.current++ } }, [load])
  const change = (name, value) => { if (!pending.current) { setForm(previous => ({ ...previous, [name]: value })); key.current = paymentKey() } }
  const amountPaise = paymentPaise(form.amount), balancePaise = Math.round(Number(data?.walletBalance || 0) * 100)
  const submit = async event => {
    event.preventDefault()
    if (pending.current) return
    if (!data || loading || amountPaise == null || amountPaise > balancePaise) { setError('Enter an amount within the current wallet balance.'); return }
    if (!/^[A-Za-z0-9][A-Za-z0-9/_.:-]{3,99}$/.test(form.paymentReference.trim())) { setError('Enter a valid UTR or receipt reference (4–100 characters).'); return }
    pending.current = true; setBusy(true); setError(''); request.current++
    try {
      const response = await adminApi.recordWalletSettlement(user._id, { amountPaise, method: form.method,
        paymentReference: form.paymentReference.trim(), note: form.note.trim(), idempotencyKey: key.current })
      if (!response.success) throw new Error(response.message || 'The payment record could not be saved.')
      if (!active.current) return
      onSaved(user._id, response.data)
      setData(previous => ({ ...previous, ...response.data })); setForm(emptyForm()); key.current = paymentKey()
      toast.success(response.data.replayed ? 'This payment is already recorded.' : 'Payment recorded and wallet updated.')
      await load()
    } catch (failure) { if (active.current) setError(failure.message || 'Unable to save. Retry with the same details or check history.') }
    finally { pending.current = false; if (active.current) setBusy(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open && !pending.current) onClose() }}>
    <DialogContent className="max-h-[85dvh] w-[calc(100vw_-_2rem)] max-w-lg overflow-y-auto" aria-busy={busy}>
      <DialogHeader className="pr-5 text-left">
        <DialogTitle>Record wallet payment</DialogTitle>
        <DialogDescription>Record money already paid outside QuickShuttle. Saving deducts only that amount from this wallet.</DialogDescription>
      </DialogHeader>
      <div><p className="break-words font-semibold">{user.name || 'Passenger'}</p><p className="text-sm text-muted-foreground">{user.phone}</p></div>
      {error && <div role="alert" className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">{error}</div>}
      {loading ? <LoadingSpinner label="Loading wallet…" /> : !data ? <Button variant="outline" onClick={load}>Retry</Button> : <>
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/30 p-3 text-sm">
          <div><p className="text-muted-foreground">Wallet balance</p><p className="mt-1 font-bold tabular-nums">{balanceAmount(balancePaise)}</p></div>
          <div><p className="text-muted-foreground">Paid externally</p><p className="mt-1 font-bold tabular-nums">{balanceAmount(data.walletSettlementSummary.amountPaise)}</p></div>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <label className="block space-y-2 text-sm font-medium"><span>Amount paid (₹)</span><Input aria-label="Amount paid" inputMode="decimal" value={form.amount} required disabled={busy || balancePaise <= 0}
            onChange={event => change('amount', event.target.value)} placeholder="0.00" maxLength={16} /></label>
          <label className="block space-y-2 text-sm font-medium"><span>Payment method</span><select aria-label="Payment method" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={form.method} disabled={busy}
            onChange={event => change('method', event.target.value)}>{Object.entries(PAYMENT_METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="block space-y-2 text-sm font-medium"><span>UTR / receipt reference</span><Input aria-label="UTR or receipt reference" value={form.paymentReference} required maxLength={100} disabled={busy} autoComplete="off"
            onChange={event => change('paymentReference', event.target.value)} placeholder="Reference for the payment already made" /></label>
          <label className="block space-y-2 text-sm font-medium"><span>Note <span className="font-normal text-muted-foreground">(optional)</span></span><Input aria-label="Payment note" value={form.note} maxLength={500} disabled={busy} onChange={event => change('note', event.target.value)} /></label>
          <p className="text-sm text-muted-foreground">Wallet after recording: <strong className="text-foreground tabular-nums">{balanceAmount(amountPaise != null && amountPaise <= balancePaise ? balancePaise - amountPaise : balancePaise)}</strong></p>
          <Button className="w-full" type="submit" disabled={busy || amountPaise == null || amountPaise > balancePaise || form.paymentReference.trim().length < 4}>{busy ? 'Saving…' : 'Confirm payment record'}</Button>
        </form>
        <section className="space-y-3 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">Payment history · {data.walletSettlementSummary.count}</h3>
          {data.records?.length ? data.records.map(record => <article key={record._id} className="space-y-1 rounded-xl border border-border p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2"><strong className="tabular-nums">{balanceAmount(Math.round(record.amount * 100))}</strong><span className="text-xs text-muted-foreground">{new Date(record.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</span></div>
            <p className="break-all">{PAYMENT_METHODS[record.settlement?.method]} · {record.settlement?.paymentReference}</p>
            <p className="text-xs text-muted-foreground">Wallet after payment: {balanceAmount(Math.round(record.balanceAfter * 100))} · Recorded by {record.settlement?.recordedByName || 'Admin'}</p>
            {record.settlement?.note && <p className="break-words text-xs text-muted-foreground">{record.settlement.note}</p>}
          </article>) : <p className="text-sm text-muted-foreground">No external payments recorded.</p>}
          {data.totalPages > 1 && <div className="flex items-center justify-between gap-2"><Button type="button" variant="outline" disabled={busy || page <= 1} onClick={() => setPage(previous => previous - 1)}>Previous</Button><span className="text-xs text-muted-foreground">{page} / {data.totalPages}</span><Button type="button" variant="outline" disabled={busy || page >= data.totalPages} onClick={() => setPage(previous => previous + 1)}>Next</Button></div>}
        </section>
      </>}
    </DialogContent>
  </Dialog>
}
