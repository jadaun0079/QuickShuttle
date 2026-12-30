import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { adminApi } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LoadingSpinner } from '@/common/components/LoadingSpinner'
import { balanceAmount } from './UserPlanBalances'
import { PlanSettlementHistory } from './PlanSettlementHistory'
import { PAYMENT_METHODS, paymentKey } from './walletSettlement'

export function PlanSettlementDialog({ user, initialPlanId = '', onClose, onSaved }) {
  const [data, setData] = useState(null), [loading, setLoading] = useState(true), [page, setPage] = useState(1)
  const [planId, setPlanId] = useState(initialPlanId), [preview, setPreview] = useState(null), [previewing, setPreviewing] = useState(false)
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const [method, setMethod] = useState('UPI'), [reference, setReference] = useState(''), [note, setNote] = useState(''), [confirmed, setConfirmed] = useState(false)
  const active = useRef(true), request = useRef(0), previewRequest = useRef(0), pending = useRef(false), key = useRef(paymentKey())
  const load = useCallback(async () => {
    const ticket = ++request.current
    setLoading(true); setError('')
    try {
      const response = await adminApi.getPlanSettlements(user._id, page)
      if (!response.success) throw new Error(response.message || 'Plan payment history could not be loaded.')
      if (active.current && ticket === request.current) {
        setData(response.data)
        setPlanId(previous => response.data.ridePlanSummary.plans.some(plan => plan.id === previous) ? previous : '')
      }
    } catch (failure) { if (active.current && ticket === request.current) setError(failure.message || 'Plan payment history could not be loaded.') }
    finally { if (active.current && ticket === request.current) setLoading(false) }
  }, [user._id, page])
  useEffect(() => { active.current = true; void load(); return () => { active.current = false; request.current++; previewRequest.current++ } }, [load])
  const loadPreview = useCallback(async () => {
    const ticket = ++previewRequest.current
    setPreview(null); setConfirmed(false); setError(''); key.current = paymentKey()
    if (!planId) { setPreviewing(false); return }
    setPreviewing(true)
    try {
      const response = await adminApi.previewPlanSettlement(user._id, planId)
      if (!response.success) throw new Error(response.message || 'The plan preview could not be loaded.')
      if (active.current && ticket === previewRequest.current) setPreview(response.data)
    } catch (failure) { if (active.current && ticket === previewRequest.current) setError(failure.message || 'The plan preview could not be loaded.') }
    finally { if (active.current && ticket === previewRequest.current) setPreviewing(false) }
  }, [user._id, planId])
  useEffect(() => { void loadPreview(); return () => { previewRequest.current++ } }, [loadPreview])
  const change = (setter, value) => { if (!pending.current) { setter(value); key.current = paymentKey() } }
  const submit = async event => {
    event.preventDefault()
    if (pending.current || loading || previewing || !preview || !confirmed || note.trim().length < 4) return
    if (preview.amountPaise > 0 && !/^[A-Za-z0-9][A-Za-z0-9/_.:-]{3,99}$/.test(reference.trim())) { setError('Enter a valid UTR or receipt reference (4–100 characters).'); return }
    pending.current = true; setBusy(true); setError(''); previewRequest.current++
    try {
      const response = await adminApi.recordPlanSettlement(user._id, { entitlementId: planId, amountPaise: preview.amountPaise,
        previewVersion: preview.previewVersion, method, paymentReference: reference.trim(), note: note.trim(), idempotencyKey: key.current })
      if (!response.success) throw new Error(response.message || 'The plan payment could not be saved.')
      if (!active.current) return
      onSaved(user._id, response.data); setPreview(null); setPlanId(''); setConfirmed(false); setReference(''); setNote(''); key.current = paymentKey()
      toast.success('Payment recorded and selected plan cancelled.'); await load()
    } catch (failure) { if (active.current) setError(failure.message || 'Retry with the same details or check the payment history.') }
    finally { pending.current = false; if (active.current) setBusy(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open && !pending.current) onClose() }}>
    <DialogContent className="max-h-[85dvh] w-[calc(100vw_-_2rem)] max-w-lg overflow-y-auto" aria-busy={busy}>
      <DialogHeader className="pr-5 text-left"><DialogTitle>Record plan payment</DialogTitle><DialogDescription>Record a refund already paid outside QuickShuttle and close the selected passenger plan.</DialogDescription></DialogHeader>
      <div><p className="break-words font-semibold">{user.name || 'Passenger'}</p><p className="text-sm text-muted-foreground">{user.phone}</p></div>
      {error && <p role="alert" className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      {loading ? <LoadingSpinner label="Loading plans…" /> : !data ? <Button variant="outline" onClick={load}>Retry</Button> : <>
        <p className="text-sm text-muted-foreground">Plan refunds paid externally: <strong className="text-foreground">{balanceAmount(data.planSettlementSummary.amountPaise)}</strong></p>
        {data.ridePlanSummary.plans.length > 0 ? <form onSubmit={submit} className="space-y-3">
          <label className="block space-y-2 text-sm font-medium"><span>Passenger plan</span><select aria-label="Passenger plan" className="min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm" value={planId} disabled={busy}
            onChange={event => { setPreview(null); setConfirmed(false); change(setPlanId, event.target.value) }}><option value="">Select a plan</option>{data.ridePlanSummary.plans.map(plan => <option key={plan.id} value={plan.id} disabled={plan.reviewRequired}>{plan.name}{plan.reviewRequired ? ' · Review required' : ` · ${balanceAmount(plan.remainingValuePaise)}`}</option>)}</select></label>
          {planId && <Button type="button" variant="outline" size="sm" disabled={busy || previewing} onClick={loadPreview}>Refresh plan preview</Button>}
          {previewing ? <LoadingSpinner label="Reviewing remaining rides…" /> : preview && <>
            <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3 text-sm">
              <div className="flex justify-between gap-3"><span>Unused paid value</span><strong>{balanceAmount(preview.amountPaise)}</strong></div>
              <p>{preview.plan.usedRides} used · {preview.plan.remainingRides} rides remaining</p>
              <p className="text-muted-foreground">Saving closes this plan and cancels {preview.cancelledTickets} remaining tickets. Wallet balance stays unchanged.</p>
            </div>
            {preview.amountPaise > 0 && <>
              <label className="block space-y-2 text-sm font-medium"><span>Amount paid (₹)</span><Input aria-label="Plan amount paid" readOnly value={(preview.amountPaise / 100).toFixed(2)} /></label>
              <label className="block space-y-2 text-sm font-medium"><span>Payment method</span><select aria-label="Plan payment method" className="min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm" value={method} disabled={busy}
                onChange={event => change(setMethod, event.target.value)}>{Object.entries(PAYMENT_METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              <label className="block space-y-2 text-sm font-medium"><span>UTR / receipt reference</span><Input aria-label="Plan payment reference" value={reference} required maxLength={100} disabled={busy} autoComplete="off" onChange={event => change(setReference, event.target.value)} /></label>
            </>}
            <label className="block space-y-2 text-sm font-medium"><span>Reason / payment note</span><Input aria-label="Plan payment note" value={note} required minLength={4} maxLength={500} disabled={busy} onChange={event => change(setNote, event.target.value)} /></label>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-sm"><input type="checkbox" aria-label="Confirm external plan refund" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={confirmed} disabled={busy} onChange={event => setConfirmed(event.target.checked)} /><span>{preview.amountPaise > 0 ? `I have already paid ${balanceAmount(preview.amountPaise)} externally and confirm cancelling this plan and its remaining tickets.` : 'No refund is due. I confirm cancelling this plan and its remaining tickets.'}</span></label>
            <Button className="w-full" type="submit" disabled={busy || !confirmed || note.trim().length < 4 || (preview.amountPaise > 0 && reference.trim().length < 4)}>{busy ? 'Saving…' : preview.amountPaise > 0 ? 'Record payment & cancel plan' : 'Cancel plan & save record'}</Button>
          </>}
        </form> : <p className="text-sm text-muted-foreground">No current plans to settle.</p>}
        <PlanSettlementHistory data={data} page={page} busy={busy} onPage={setPage} />
      </>}
    </DialogContent>
  </Dialog>
}
