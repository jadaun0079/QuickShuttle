import { useState } from 'react';
import { Mail, Plus, ShieldCheck, Pencil, Power, CheckCircle2, Send, LoaderCircle, Copy } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { campaignApi } from '@/lib/api';
import { useCampaignData } from './hooks';
import { cardClass, dateLabel } from './constants';
import { CampaignLoading, EmptyState, ErrorNotice } from './CampaignUi';
import SenderForm from './SenderForm';
export default function SenderSettings() {
  const [editing, setEditing] = useState(undefined), [busy, setBusy] = useState('');
  const resource = useCampaignData(async () => {
    const [senders, metadata] = await Promise.all([campaignApi.senders(), campaignApi.metadata()]);
    return { data: { senders: senders.data, ...metadata.data } };
  });
  const run = async (sender, action) => {
    setBusy(`${sender._id}:${action}`);
    try {
      if (action === 'verify') await campaignApi.verifySender(sender._id);
      if (action === 'test') await campaignApi.testSender(sender._id);
      if (action === 'toggle') await campaignApi.saveSender({ ...sender, active: !sender.active }, sender._id);
      toast.success(action === 'verify' ? 'Sender connection verified' : action === 'test' ? 'Test accepted. Check your admin mailbox.' : 'Sender updated');
      resource.reload();
    } catch (error) { toast.error(error.message); }
    finally { setBusy(''); }
  };
  const copy = async (value) => { try { await navigator.clipboard.writeText(value); toast.success('Webhook URL copied'); } catch { toast.error('Could not copy. Select and copy the displayed URL.'); } };
  return <div className="space-y-5"><div className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-bold">Sender connections</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Connect your delivery provider, verify the sender and set a sending pace. Your application can stay on its current server.</p></div><Button onClick={() => setEditing(null)}><Plus />Add sender</Button></div>
    <ErrorNotice message={resource.error} retry={resource.reload} />
    {editing !== undefined && <SenderForm sender={editing} encryptionReady={resource.data?.encryptionReady} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); resource.reload(); }} />}
    {resource.loading ? <CampaignLoading /> : !resource.data?.senders.length ? <section className={cardClass}><EmptyState title="Connect your first sender" description="Add an approved email provider, then verify your sender before creating a campaign." /></section> : <div className="grid gap-4 lg:grid-cols-2">{resource.data.senders.map((sender) => <article key={sender._id} className={`${cardClass} space-y-4 p-5`}><div className="flex items-start justify-between gap-3"><div className="flex min-w-0 items-start gap-3"><div className="rounded-xl bg-secondary/25 p-3"><Mail className="h-5 w-5" /></div><div className="min-w-0"><h2 className="break-words font-semibold">{sender.name}</h2><p className="mt-1 break-all text-sm text-muted-foreground">{sender.email}</p><span className="mt-2 inline-flex rounded-full border bg-muted/30 px-2 py-0.5 text-xs uppercase">{sender.provider}</span></div></div><Button aria-label={`Edit ${sender.email}`} variant="ghost" size="icon" onClick={() => setEditing(sender)}><Pencil /></Button></div>
      <div className="flex items-center gap-2 text-sm"><ShieldCheck className={`h-4 w-4 ${sender.verifiedAt && sender.active ? 'text-emerald-600' : 'text-muted-foreground'}`} /><span>{!sender.active ? 'Disconnected' : sender.verifiedAt ? 'Verified sender' : 'Connection needs verification'}</span></div>
      <div className="grid grid-cols-2 gap-3 rounded-xl bg-muted/30 p-3 text-xs"><p><span className="block text-muted-foreground">Rate limit</span><strong className="mt-1 block">{sender.perMinute}/minute · {sender.perDay}/day</strong></p><p><span className="block text-muted-foreground">Last verified · IST</span><strong className="mt-1 block">{dateLabel(sender.verifiedAt)}</strong></p></div>
      {sender.provider === 'resend' && <div className="rounded-xl border p-3"><div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold">Delivery event webhook</span><Button aria-label={`Copy webhook URL for ${sender.email}`} variant="ghost" size="icon-sm" onClick={() => copy(`${sender.publicUrl}/api/campaigns/webhooks/resend/${sender._id}`)}><Copy /></Button></div><code className="mt-1 block break-all text-[11px] text-muted-foreground">{sender.publicUrl}/api/campaigns/webhooks/resend/{sender._id}</code><p className="mt-2 text-xs text-muted-foreground">{sender.hasWebhookSecret ? 'Signing secret saved.' : 'Save the provider signing secret to enable verified delivery events.'}</p></div>}
      <div className="flex flex-wrap gap-2 border-t pt-4"><Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => run(sender, 'verify')}>{busy === `${sender._id}:verify` ? <LoaderCircle className="animate-spin" /> : <CheckCircle2 />}Verify</Button><Button size="sm" variant="outline" disabled={Boolean(busy) || !sender.verifiedAt || !sender.active} onClick={() => run(sender, 'test')}><Send />Send me a test</Button><Button size="sm" variant="ghost" disabled={Boolean(busy)} onClick={() => run(sender, 'toggle')}><Power />{sender.active ? 'Disconnect' : 'Reconnect'}</Button></div>
    </article>)}</div>}
  </div>;
}
