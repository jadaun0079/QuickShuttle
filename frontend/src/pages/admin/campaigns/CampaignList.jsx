import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, Plus, Search, ArrowUpRight, RefreshCw, Send, Eye, AlertCircle, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { campaignApi } from '@/lib/api';
import { useCampaignData, useDebounced } from './hooks';
import { CAMPAIGN, LABELS, cardClass, fieldClass, dateLabel, countLabel } from './constants';
import { CampaignLoading, ConfirmAction, EmptyState, ErrorNotice, Pagination, StatusBadge } from './CampaignUi';
export default function CampaignList() {
  const [query, setQuery] = useState(''), [status, setStatus] = useState(''), [page, setPage] = useState(1), [deleting, setDeleting] = useState(null), [busy, setBusy] = useState(false);
  const q = useDebounced(query), resource = useCampaignData(() => campaignApi.list({ q, status, page }), [q, status, page], 6000);
  const remove = async () => {
    setBusy(true);
    try { await campaignApi.remove(deleting._id); toast.success('Draft deleted'); setDeleting(null); resource.reload(); }
    catch (error) { toast.error(error.message); }
    finally { setBusy(false); }
  };
  return <div className="space-y-5">
    <section className="flex flex-wrap items-center justify-between gap-5 rounded-3xl border border-primary/10 bg-gradient-to-br from-primary/10 via-card to-secondary/20 p-5 md:p-7"><div><span className="mb-3 inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs font-semibold"><Mail className="h-3.5 w-3.5" />Passenger communications</span><h1 className="text-2xl font-bold tracking-tight md:text-3xl">The right update. The right passengers.</h1><p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">Create focused audiences, send individual emails and follow each campaign in one place.</p></div><Button asChild className="rounded-xl"><Link to="/dashboard/campaigns/new"><Plus />Create campaign</Link></Button></section>
    <section className={`${cardClass} space-y-5 p-4 md:p-5`}>
      <div className="flex flex-wrap gap-3"><div className="relative min-w-44 flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input aria-label="Search campaigns" placeholder="Search campaigns…" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} className="h-11 pl-9" /></div><select aria-label="Campaign status" className={`${fieldClass} sm:max-w-48`} value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="">All statuses</option>{Object.values(CAMPAIGN).map((key) => <option key={key} value={key}>{LABELS[key]}</option>)}</select><Button aria-label="Refresh campaigns" variant="outline" className="h-11" onClick={resource.reload}><RefreshCw className={resource.loading ? 'animate-spin' : ''} /></Button></div>
      <ErrorNotice message={resource.error} retry={resource.reload} />
      {resource.loading ? <CampaignLoading /> : !resource.data?.items.length ? <EmptyState title={query || status ? 'No matching campaigns' : 'No campaigns yet'} description={query || status ? 'Try another search or status.' : 'Create your first campaign to keep passengers informed.'} /> : <div className="space-y-4">{resource.data.items.map((item) => <article key={item._id} className="overflow-hidden rounded-2xl border bg-card transition-shadow hover:shadow-md"><div className="flex flex-wrap items-start justify-between gap-3 p-4"><div className="min-w-0 flex-1"><div className="mb-2 flex flex-wrap items-center gap-2"><StatusBadge status={item.status} /><span className="text-xs text-muted-foreground">{dateLabel(item.createdAt)} IST</span></div><Link to={`/dashboard/campaigns/${item._id}`} className="break-words text-lg font-semibold hover:underline">{item.name}</Link><p className="mt-1 break-words text-sm text-muted-foreground">{item.subject}</p><p className="mt-2 break-all text-xs text-muted-foreground">From {item.senderId?.email || 'Sender unavailable'} · {countLabel(item.total)} recipients</p></div><div className="flex gap-2">{item.status === CAMPAIGN.DRAFT && <Button type="button" aria-label={`Delete ${item.name}`} variant="ghost" size="icon" onClick={() => setDeleting(item)}><Trash2 className="text-muted-foreground" /></Button>}<Button asChild variant="outline" size="sm"><Link to={`/dashboard/campaigns/${item._id}`}>View<ArrowUpRight /></Link></Button></div></div><div className="grid grid-cols-3 divide-x border-t bg-muted/25">{[[Send, 'Sent', item.stats?.sent], [Eye, 'Opened', item.stats?.opened], [AlertCircle, 'Failed', (item.stats?.failed || 0) + (item.stats?.bounced || 0)]].map(([Icon, label, number]) => <div key={label} className="flex flex-col items-center justify-center gap-1 p-3 text-sm sm:flex-row sm:gap-2"><span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="h-4 w-4" />{label}</span><strong>{countLabel(number)}</strong></div>)}</div></article>)}</div>}
      <Pagination page={page} total={resource.data?.total || 0} onChange={setPage} />
    </section>
    {deleting && <ConfirmAction title="Delete this draft?" description={`“${deleting.name}” has not been sent. This will remove the draft.`} busy={busy} label="Delete draft" onClose={() => setDeleting(null)} onConfirm={remove} />}
  </div>;
}
