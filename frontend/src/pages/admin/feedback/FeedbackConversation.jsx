import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, LockKeyhole, Send, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { feedbackApi } from '@/lib/api';
import { FEEDBACK_STATUS, FEEDBACK_SENDERS, STATUSES, dateLabel } from './feedbackUi';

export default function FeedbackConversation({ record, reply, setReply, status, setStatus, sending, send, saveStatus }) {
  const [image, setImage] = useState(''), [imageLoading, setImageLoading] = useState(false), [error, setError] = useState('');
  const viewport = useRef(null), nearBottom = useRef(true), active = useRef(false);
  const messages = useMemo(() => [{ _id: `original-${record._id}`, sender: FEEDBACK_SENDERS.PASSENGER, body: record.message, createdAt: record.createdAt, hasAttachment: record.hasAttachment }, ...record.messages], [record]);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => { if (nearBottom.current && viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight; }, [messages.length, image]);
  const showImage = async () => {
    if (imageLoading) return;
    setImageLoading(true); setError('');
    try { const result = await feedbackApi.attachment(record._id); if (active.current) setImage(result.data.dataUrl); }
    catch (cause) { if (active.current) setError(cause.message); }
    finally { if (active.current) setImageLoading(false); }
  };
  return <section className="flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-muted/20">
    <div ref={viewport} role="log" aria-label="Feedback messages" aria-live="polite" className="h-[380px] space-y-4 overflow-y-auto p-4 sm:h-[460px]"
      onScroll={(event) => { const el = event.currentTarget; nearBottom.current = el.scrollHeight - el.clientHeight - el.scrollTop < 100; }}>
      {messages.map((message) => {
        const mine = message.sender === FEEDBACK_SENDERS.ADMIN;
        return <div key={message._id} className={`flex ${mine ? 'justify-end pl-8' : 'justify-start pr-8'}`}>
          <div className={`max-w-full rounded-2xl px-4 py-3 ${mine ? 'rounded-tr-sm bg-primary text-primary-foreground' : 'rounded-tl-sm border bg-card'}`}>
            <p className={`mb-1 text-[11px] font-bold ${mine ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>{mine ? 'QuickShuttle team' : record.passenger?.name || 'Passenger'}</p>
            <p className="whitespace-pre-wrap break-words text-sm leading-6">{message.body}</p>
            {message.hasAttachment && <div className="mt-3">{image ? <img src={image} alt="Feedback screenshot" className="max-h-64 max-w-full rounded-lg object-contain" /> : <Button type="button" variant="outline" size="sm" onClick={showImage} disabled={imageLoading}><Image className="mr-2 h-4 w-4" />{imageLoading ? 'Loading…' : 'View screenshot'}</Button>}</div>}
            <p className={`mt-2 text-right text-[10px] ${mine ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}>{dateLabel(message.createdAt)}</p>
          </div>
        </div>;
      })}
      {record.status === FEEDBACK_STATUS.RESOLVED && <p className="flex items-center justify-center gap-2 rounded-xl border bg-background p-3 text-xs text-muted-foreground"><LockKeyhole className="h-4 w-4" />Chat ended · Feedback resolved</p>}
    </div>
    {error && <p role="alert" className="px-4 py-2 text-xs text-destructive">{error}</p>}
    <form onSubmit={(event) => { nearBottom.current = true; void send(event); }} className="space-y-3 border-t bg-background p-4">
      <label htmlFor="feedback-reply" className="text-sm font-bold">Message passenger</label>
      <textarea id="feedback-reply" value={reply} onChange={(event) => setReply(event.target.value)} maxLength={3000} rows={3} disabled={sending}
        placeholder="Type your reply…" className="w-full resize-y rounded-xl border bg-card p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-xs">Status<select aria-label="Chat status" value={status} onChange={(event) => setStatus(event.target.value)} disabled={sending} className="rounded-lg border bg-background p-2">{Object.entries(STATUSES).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <span className="text-[10px] text-muted-foreground">{reply.length}/3000</span>
      </div>
      <div className="flex flex-wrap gap-2"><Button disabled={sending || reply.trim().length < 2} type="submit">{sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}Send reply</Button><Button type="button" variant="outline" disabled={sending || status === record.status} onClick={saveStatus}>Update status</Button></div>
      {record.status === FEEDBACK_STATUS.RESOLVED && <p className="text-[11px] leading-5 text-muted-foreground">The passenger cannot type in a resolved chat. Select In progress and update the status to reopen it.</p>}
    </form>
  </section>;
}
