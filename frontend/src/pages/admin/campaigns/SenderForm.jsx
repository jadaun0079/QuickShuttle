import { useEffect, useState } from 'react';
import { LoaderCircle, LockKeyhole, Save, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { campaignApi } from '@/lib/api';
import { cardClass, fieldClass } from './constants';
const empty = { name: 'QuickShuttle', email: '', replyTo: '', provider: 'resend', publicUrl: '', host: '', port: 587, username: '', secret: '', webhookSecret: '', perMinute: 30, perDay: 500, active: true };
export default function SenderForm({ sender, encryptionReady, onSaved, onClose }) {
  const [form, setForm] = useState(empty), [busy, setBusy] = useState(false);
  useEffect(() => { setForm(sender ? { ...empty, ...sender, secret: '', webhookSecret: '' } : empty); }, [sender]);
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const save = async (event) => {
    event.preventDefault(); setBusy(true);
    try { await campaignApi.saveSender(form, sender?._id); toast.success('Sender saved. Verify the connection before sending.'); onSaved(); }
    catch (error) { toast.error(error.message); }
    finally { setBusy(false); }
  };
  return <form onSubmit={save} className={`${cardClass} space-y-5 p-4 md:p-6`}>
    <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">{sender ? 'Edit sender connection' : 'Connect an email sender'}</h2><p className="mt-1 text-sm text-muted-foreground">Credentials are encrypted on the server and hidden after saving.</p></div><Button aria-label="Close sender form" type="button" variant="ghost" size="icon" disabled={busy} onClick={onClose}><X /></Button></div>
    {encryptionReady === false && <div role="alert" className="rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">Set CAMPAIGN_ENCRYPTION_KEY on the backend before saving credentials. Setup instructions are in README.md.</div>}
    <label className="block space-y-2 text-sm font-medium"><span>Sending provider</span><select aria-label="Sending provider" className={fieldClass} value={form.provider} onChange={(event) => { update('provider', event.target.value); update('secret', ''); }}><option value="resend">Resend · HTTPS API</option><option value="smtp">SMTP · email + app password / SMTP credentials</option></select></label>
    <div className="grid gap-4 sm:grid-cols-2">
      {[['name', 'Sender name', 'text', 'QuickShuttle'], ['email', 'Sender email', 'email', 'updates@yourdomain.com'], ['replyTo', 'Reply-to email (optional)', 'email', 'Your Zoho support email'], ['publicUrl', 'Public API origin', 'url', 'https://api.yourdomain.com']].map(([key, label, type, placeholder]) => <label key={key} className="space-y-2 text-sm font-medium"><span>{label}</span><Input aria-label={label} type={type} required={key !== 'replyTo'} value={form[key]} onChange={(event) => update(key, event.target.value)} placeholder={placeholder} /></label>)}
    </div>
    <p className="text-xs leading-5 text-muted-foreground">Public API origin is the externally reachable backend address, without /api. It is used for tracking, unsubscribe and provider events.</p>
    {form.provider === 'smtp' && <div className="grid gap-4 rounded-xl border bg-muted/20 p-4 sm:grid-cols-2">
      <label className="space-y-2 text-sm font-medium"><span>SMTP host</span><Input aria-label="SMTP host" required value={form.host} placeholder="Your provider's SMTP hostname" onChange={(event) => update('host', event.target.value)} /></label>
      <label className="space-y-2 text-sm font-medium"><span>Security / port</span><select aria-label="SMTP port" className={fieldClass} value={form.port} onChange={(event) => update('port', Number(event.target.value))}><option value={587}>STARTTLS · 587</option><option value={465}>TLS · 465</option></select></label>
      <label className="space-y-2 text-sm font-medium sm:col-span-2"><span>SMTP username</span><Input aria-label="SMTP username" value={form.username} placeholder="Defaults to sender email" onChange={(event) => update('username', event.target.value)} /></label>
      <p className="text-xs leading-5 text-muted-foreground sm:col-span-2">Use a provider that permits campaigns. Normal Zoho Mail does not permit bulk/automated email; Zoho Campaigns is a separate product. DigitalOcean may block SMTP ports. Check your provider's approved quota.</p>
    </div>}
    <label className="block space-y-2 text-sm font-medium"><span>{form.provider === 'resend' ? 'Resend API key' : 'App password / SMTP password'}</span><Input aria-label="Sender secret" type="password" autoComplete="new-password" required={!sender || sender.provider !== form.provider} value={form.secret} onChange={(event) => update('secret', event.target.value)} placeholder={sender ? 'Leave blank to keep the saved secret' : 'Enter your provider credential'} /></label>
    {form.provider === 'resend' && <><p className="text-xs leading-5 text-muted-foreground">Verify your sender domain in Resend. Use a key with domain-read and sending permissions. Your Zoho mailbox can remain the reply-to address.</p><label className="block space-y-2 text-sm font-medium"><span>Webhook signing secret (optional)</span><Input aria-label="Webhook signing secret" type="password" autoComplete="new-password" value={form.webhookSecret} onChange={(event) => update('webhookSecret', event.target.value)} placeholder={sender?.hasWebhookSecret ? 'Saved · leave blank to keep' : 'whsec_…'} /></label></>}
    <div className="grid gap-4 sm:grid-cols-2">{[['perMinute', 'Emails per minute', 120], ['perDay', 'Emails per day (UTC)', 1000000]].map(([key, label, max]) => <label key={key} className="space-y-2 text-sm font-medium"><span>{label}</span><Input aria-label={label} type="number" min={1} max={max} required value={form[key]} onChange={(event) => update(key, Number(event.target.value))} /></label>)}</div>
    <p className="text-xs text-muted-foreground">Set these within your provider's quota. The queue waits when a quota is reached.</p>
    <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-4"><span className="inline-flex items-center gap-2 text-xs text-muted-foreground"><LockKeyhole className="h-4 w-4" />AES-256-GCM encrypted credentials</span><Button disabled={busy || !encryptionReady} type="submit">{busy ? <LoaderCircle className="animate-spin" /> : <Save />}Save connection</Button></div>
  </form>;
}
