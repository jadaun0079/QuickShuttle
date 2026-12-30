import { LoaderCircle, RefreshCw, Mail, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { LABELS, STATUS_TONES, countLabel } from './constants';
import { LoadingSpinner } from '@/common/components/LoadingSpinner';
export function CampaignLoading() {
  return <LoadingSpinner label="Loading campaigns…" />;
}
export function ErrorNotice({ message, retry }) {
  return message ? <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive"><span>{message}</span>{retry && <Button variant="outline" size="sm" onClick={retry}><RefreshCw />Retry</Button>}</div> : null;
}
export function StatusBadge({ status }) {
  const positive = STATUS_TONES[status] === 'positive', negative = STATUS_TONES[status] === 'negative';
  return <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${positive ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : negative ? 'border-destructive/20 bg-destructive/5 text-destructive' : 'border-border bg-muted text-muted-foreground'}`}>{LABELS[status] || status}</span>;
}
export function Pagination({ page, total, limit = 25, onChange }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm text-muted-foreground"><span>{countLabel(total)} results · Page {page}</span><div className="flex gap-2"><Button aria-label="Previous page" variant="outline" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}><ChevronLeft />Previous</Button><Button aria-label="Next page" variant="outline" size="sm" disabled={page * limit >= total} onClick={() => onChange(page + 1)}>Next<ChevronRight /></Button></div></div>;
}
export function EmptyState({ title = 'No campaigns yet', description = 'Create your first campaign to keep passengers informed.', children }) {
  return <div className="py-14 text-center"><div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary/30 text-primary"><Mail /></div><h2 className="font-semibold">{title}</h2><p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">{description}</p>{children}</div>;
}
export function ConfirmAction({ title, description, label = 'Confirm', busy, onConfirm, onClose, children }) {
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}><DialogContent className="sm:max-w-lg"><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>{children}<div className="flex justify-end gap-2"><Button variant="outline" disabled={busy} onClick={onClose}>Back</Button><Button disabled={busy} onClick={onConfirm}>{busy && <LoaderCircle className="animate-spin" />}{label}</Button></div></DialogContent></Dialog>;
}
