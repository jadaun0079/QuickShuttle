import { Mail, Phone, ShieldCheck } from 'lucide-react';
import { CATEGORIES, STATUSES, STATUS_STYLE, dateLabel } from './feedbackUi';

export default function FeedbackPassengerDetails({ record }) {
  const passenger = record.passenger || {};
  return <aside className="space-y-4">
    <div className="rounded-2xl border bg-muted/40 p-4">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-primary text-lg font-bold text-primary-foreground">{passenger.name?.[0]?.toUpperCase() || 'P'}</div>
      <h3 className="font-bold">{passenger.name || 'Passenger'}</h3>
      <p className="mt-1 break-all text-xs text-muted-foreground">Passenger ID: {record.passengerId}</p>
      <div className="mt-4 space-y-3 text-sm">
        <p className="flex items-center gap-2"><Phone className="h-4 w-4 shrink-0" /><span className="break-all">{passenger.phone || 'No phone'}</span></p>
        <p className="flex items-center gap-2"><Mail className="h-4 w-4 shrink-0" /><span className="break-all">{passenger.email || 'No email'}</span></p>
        {passenger.city && <p>{passenger.city}</p>}
      </div>
      <p className="mt-4 flex items-start gap-2 rounded-lg bg-background p-2 text-xs text-muted-foreground"><ShieldCheck className="h-4 w-4 shrink-0" />{record.allowContact ? 'Passenger agreed to follow-up by phone or email.' : 'Reply in the app. Direct contact permission was not given.'}</p>
      {record.allowContact && <div className="mt-3 flex flex-wrap gap-2">
        {passenger.phone && <a className="rounded-lg border bg-background px-3 py-2 text-xs font-semibold" href={`tel:${passenger.phone.replace(/[^+0-9]/g, '')}`}>Call</a>}
        {passenger.email && <a className="rounded-lg border bg-background px-3 py-2 text-xs font-semibold" href={`mailto:${encodeURIComponent(passenger.email)}`}>Email</a>}
      </div>}
    </div>
    <div className="rounded-2xl border p-4 text-sm">
      <p className="text-xs text-muted-foreground">Feedback subject</p><p className="mt-1 break-words font-semibold">{record.subject}</p>
      <p className="mt-4 text-xs text-muted-foreground">Category</p><p className="mt-1 font-semibold">{CATEGORIES[record.category]}</p>
      <p className="mt-4 text-xs text-muted-foreground">Experience rating</p><p className="mt-1 font-semibold">{record.rating ? `${record.rating} / 5` : 'Not rated'}</p>
      <p className="mt-4 text-xs text-muted-foreground">Received · IST</p><p className="mt-1 text-xs">{dateLabel(record.createdAt)}</p>
      <span className={`mt-3 inline-flex rounded-full border px-2.5 py-1 text-xs font-bold ${STATUS_STYLE[record.status]}`}>{STATUSES[record.status]}</span>
    </div>
  </aside>;
}
