import { useState } from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { campaignApi } from '@/lib/api';
import { useCampaignData, useDebounced } from './hooks';
import { cardClass, fieldClass, LABELS, RECIPIENT, dateLabel } from './constants';
import { CampaignLoading, EmptyState, ErrorNotice, Pagination, StatusBadge } from './CampaignUi';
export default function RecipientReport({ id }) {
  const [query, setQuery] = useState(''), [status, setStatus] = useState(''), [page, setPage] = useState(1);
  const q = useDebounced(query), resource = useCampaignData(() => campaignApi.recipients(id, { q, status, page }), [id, q, status, page], 7000);
  return <section className={`${cardClass} space-y-4 p-4 md:p-5`}><div><h2 className="font-semibold">Recipient activity</h2><p className="mt-1 text-xs text-muted-foreground">Delivery, estimated opens and failures for each individual email.</p></div>
    <div className="flex flex-wrap gap-3"><div className="relative min-w-44 flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input aria-label="Search campaign recipients" className="h-11 pl-9" placeholder="Search name, email or phone" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} /></div><select aria-label="Recipient status" className={`${fieldClass} sm:max-w-48`} value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="">All recipients</option>{Object.values(RECIPIENT).map((key) => <option key={key} value={key}>{LABELS[key]}</option>)}</select></div>
    <ErrorNotice message={resource.error} retry={resource.reload} />
    {resource.loading ? <CampaignLoading /> : !resource.data?.items.length ? <EmptyState title="No recipients to show" description="Draft audiences appear here after the campaign is scheduled and prepared. For active campaigns, try a different filter." /> : <div className="overflow-x-auto rounded-xl border"><table className="w-full min-w-[720px] text-left text-sm"><thead className="border-b bg-muted/30 text-xs text-muted-foreground"><tr>{['Passenger', 'Status', 'Sent · IST', 'Opened · IST', 'Details'].map((title) => <th key={title} className="p-3 font-medium">{title}</th>)}</tr></thead><tbody className="divide-y">{resource.data.items.map((row) => <tr key={row._id}><td className="p-3"><p className="font-medium">{row.name || 'Passenger'}</p><p className="mt-1 break-all text-xs text-muted-foreground">{row.email}</p></td><td className="p-3"><StatusBadge status={row.status} />{row.unsubscribedAt && <p className="mt-1 text-xs text-muted-foreground">Unsubscribed</p>}</td><td className="p-3 text-xs text-muted-foreground">{dateLabel(row.sentAt)}</td><td className="p-3 text-xs text-muted-foreground">{dateLabel(row.openedAt)}</td><td className="max-w-56 p-3 text-xs text-muted-foreground">{row.lastError || (row.deliveredAt ? `Delivered ${dateLabel(row.deliveredAt)}` : row.clickedAt ? `Clicked ${dateLabel(row.clickedAt)}` : '—')}</td></tr>)}</tbody></table></div>}
    <Pagination page={page} total={resource.data?.total || 0} onChange={setPage} />
  </section>;
}
