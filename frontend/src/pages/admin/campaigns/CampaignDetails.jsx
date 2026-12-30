import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Send, Pause, Play, X, Copy, Pencil, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { campaignApi } from '@/lib/api';
import { useCampaignData } from './hooks';
import { CAMPAIGN, cardClass, fieldClass, dateLabel, countLabel } from './constants';
import { CampaignLoading, ConfirmAction, ErrorNotice, StatusBadge } from './CampaignUi';
import RecipientReport from './RecipientReport';
export default function CampaignDetails() {
  const { id } = useParams(), navigate = useNavigate(), [search] = useSearchParams();
  const resource = useCampaignData(() => campaignApi.detail(id), [id], 6000);
  const [confirm, setConfirm] = useState(search.get('review') === '1' ? 'send' : ''), [busy, setBusy] = useState(false), [when, setWhen] = useState('');
  const item = resource.data;
  const audience = useCampaignData(() => campaignApi.audience({ audience: item.audience, selectionMode: item.selectionMode, selectedIds: item.selectedIds, excludedIds: item.excludedIds }, { limit: 1 }), [item?._id, item?.updatedAt], 0, item?.status === CAMPAIGN.DRAFT);
  const count = item?.status === CAMPAIGN.DRAFT ? audience.data?.total : item?.total;
  const run = async (action) => {
    setBusy(true);
    try {
      if (action === 'duplicate') {
        const result = await campaignApi.create({ ...item, name: `${item.name.slice(0, 130)} (copy)`, senderId: item.senderId?._id });
        navigate(`/dashboard/campaigns/${result.data._id}/edit`); return;
      }
      await campaignApi.action(id, action, action === 'send' && when ? { scheduledAt: new Date(`${when}:00+05:30`).toISOString() } : {});
      toast.success(action === 'send' ? 'Campaign scheduled for background sending' : 'Campaign updated');
      setConfirm(''); resource.reload();
    } catch (error) { toast.error(error.message); }
    finally { setBusy(false); }
  };
  if (resource.loading && !item) return <CampaignLoading />;
  if (!item) return <ErrorNotice message={resource.error} retry={resource.reload} />;
  const active = [CAMPAIGN.SCHEDULED, CAMPAIGN.PREPARING, CAMPAIGN.SENDING].includes(item.status);
  return <div className="space-y-5"><Link to="/dashboard/campaigns" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="h-4 w-4" />Campaigns</Link>
    <ErrorNotice message={resource.error || audience.error} retry={resource.error ? resource.reload : audience.reload} />
    <section className={`${cardClass} space-y-5 p-5 md:p-6`}><div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0"><StatusBadge status={item.status} /><h1 className="mt-3 break-words text-2xl font-bold">{item.name}</h1><p className="mt-2 break-all text-sm text-muted-foreground">{item.senderId?.name} · {item.senderId?.email}</p><p className="mt-1 text-xs text-muted-foreground">Created {dateLabel(item.createdAt)} IST{item.scheduledAt ? ` · Scheduled ${dateLabel(item.scheduledAt)} IST` : ''}</p></div><div className="flex flex-wrap gap-2">
      {item.status === CAMPAIGN.DRAFT && <><Button asChild variant="outline"><Link to={`/dashboard/campaigns/${id}/edit`}><Pencil />Edit</Link></Button><Button disabled={busy || !count || audience.loading} onClick={() => setConfirm('send')}><Send />Review & send</Button></>}
      {active && <Button variant="outline" disabled={busy} onClick={() => run('pause')}><Pause />Pause</Button>}
      {[CAMPAIGN.PAUSED, CAMPAIGN.FAILED].includes(item.status) && <Button disabled={busy} onClick={() => run('resume')}><Play />Resume</Button>}
      {(active || [CAMPAIGN.PAUSED, CAMPAIGN.FAILED].includes(item.status)) && <Button variant="outline" disabled={busy} onClick={() => setConfirm('cancel')}><X />Cancel</Button>}
      {[CAMPAIGN.COMPLETED, CAMPAIGN.PAUSED].includes(item.status) && item.stats?.failed > 0 && <Button variant="outline" disabled={busy} onClick={() => setConfirm('retry')}><RefreshCw />Retry failed</Button>}
      <Button variant="ghost" disabled={busy} onClick={() => run('duplicate')}><Copy />Duplicate</Button>
    </div></div>
    {item.lastError && <ErrorNotice message={item.lastError} />}
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">{[['Recipients', count], ['Sent', item.stats?.sent], ['Delivered', item.stats?.delivered], ['Opened', item.stats?.opened], ['Failed / bounced', (item.stats?.failed || 0) + (item.stats?.bounced || 0)], ['Queued', item.stats?.queued]].map(([label, value]) => <div key={label} className="rounded-xl border bg-muted/20 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-semibold">{countLabel(value)}</p></div>)}</div>
    <p className="text-xs leading-5 text-muted-foreground">Sent means accepted by the sending provider. Delivered is confirmed by provider events when configured. Opens are estimates; image blocking, privacy proxies and security scanners affect tracking.</p>
    {item.stats?.unknown > 0 && <ErrorNotice message={`${countLabel(item.stats.unknown)} deliveries need review. Check provider logs before creating another send to those recipients.`} />}
    </section>
    <section className={`${cardClass} p-4 md:p-5`}><h2 className="font-semibold">{item.subject}</h2>{item.previewText && <p className="mt-2 text-sm text-muted-foreground">{item.previewText}</p>}<iframe title="Campaign message preview" sandbox="" referrerPolicy="no-referrer" className="mt-4 h-80 w-full rounded-xl border bg-white" srcDoc={`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body>${item.html}</body></html>`} /></section>
    {item.status !== CAMPAIGN.DRAFT && <RecipientReport id={id} />}
    {confirm && <ConfirmAction title={confirm === 'send' ? 'Ready to send this campaign?' : confirm === 'retry' ? 'Retry failed emails?' : 'Cancel this campaign?'} description={confirm === 'send' ? `${countLabel(count)} passengers will receive separate emails from ${item.senderId?.email}. Sending runs in the background within your provider limits.` : confirm === 'retry' ? 'Only failed sends will be retried. Uncertain deliveries are kept for manual review.' : 'Queued emails will be stopped. An email already in flight may still finish.'} busy={busy || (confirm === 'send' && (!count || audience.loading))} label={confirm === 'send' ? when ? 'Schedule campaign' : 'Send campaign' : confirm === 'retry' ? 'Retry failed' : 'Cancel campaign'} onClose={() => setConfirm('')} onConfirm={() => run(confirm)}>
      {confirm === 'send' && <label className="space-y-2 text-sm"><span>Send later (IST, optional)</span><input aria-label="Schedule campaign in IST" type="datetime-local" className={fieldClass} value={when} onChange={(event) => setWhen(event.target.value)} /><p className="text-xs text-muted-foreground">Leave empty to start now. Eligibility is rechecked before sending.</p></label>}
    </ConfirmAction>}
  </div>;
}
