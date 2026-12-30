import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, Users, CheckCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { campaignApi } from '@/lib/api';
import { useCampaignData, useDebounced } from './hooks';
import { CampaignLoading, EmptyState, ErrorNotice, Pagination } from './CampaignUi';
import { countLabel } from './constants';
export default function RecipientPreview({ value, onChange, onCount, enabled = true }) {
  const [open, setOpen] = useState(false), [query, setQuery] = useState(''), [page, setPage] = useState(1);
  const q = useDebounced(query), requestKey = useMemo(() => JSON.stringify(value), [value]), serialized = useDebounced(requestKey);
  const resource = useCampaignData(async () => {
    const response = await campaignApi.audience({ ...JSON.parse(serialized), viewAll: true }, { page, limit: open ? 25 : 1, q: open ? q : '' });
    return response;
  }, [serialized, page, q, open], 0, enabled);
  const data = resource.data;
  useEffect(() => { onCount?.(enabled && !resource.loading ? data?.selectedTotal || 0 : 0); }, [data, resource.loading, enabled, onCount]);
  const selected = useMemo(() => new Set(value.selectedIds), [value.selectedIds]), excluded = useMemo(() => new Set(value.excludedIds), [value.excludedIds]);
  const checked = (id) => value.selectionMode === 'MANUAL' ? selected.has(id) : !excluded.has(id);
  const toggle = useCallback((id) => {
    const field = value.selectionMode === 'MANUAL' ? 'selectedIds' : 'excludedIds';
    const items = value[field] || [];
    onChange({ ...value, [field]: items.includes(id) ? items.filter((item) => item !== id) : [...items, id] });
  }, [value, onChange]);
  const items = data?.items || [];
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/15 bg-secondary/15 p-4">
      <div className="flex items-center gap-3"><Users className="h-5 w-5 shrink-0 text-primary" /><div><p className="font-semibold">{resource.loading ? 'Updating selection…' : `${countLabel(enabled ? data?.selectedTotal : 0)} passengers selected`}</p><p className="mt-0.5 text-xs text-muted-foreground">Valid emails only · duplicates and unsubscribed addresses excluded</p></div></div>
      <Button type="button" variant="outline" disabled={!enabled} onClick={() => { setPage(1); setQuery(''); setOpen(true); }}>View recipients</Button>
    </div>
    <ErrorNotice message={resource.error} retry={resource.reload} />
    {open && <Dialog open onOpenChange={setOpen}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl"><DialogHeader><DialogTitle>Campaign recipients</DialogTitle><DialogDescription>Search checks this audience; it does not change who is selected.</DialogDescription></DialogHeader>
      <div className="flex flex-wrap items-center justify-between gap-3"><strong className="text-primary">{countLabel(data?.selectedTotal)} selected</strong><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" onClick={() => onChange({ ...value, selectionMode: 'ALL', selectedIds: [], excludedIds: [] })}><CheckCheck />Select all matching</Button><Button type="button" variant="ghost" size="sm" onClick={() => onChange({ ...value, selectionMode: 'MANUAL', selectedIds: [], excludedIds: [] })}>Clear selection</Button></div></div>
      <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input aria-label="Search recipients" placeholder="Search selected audience by name, email or phone" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} className="h-11 pl-9" /></div>
      <p className="text-xs text-muted-foreground">{value.selectionMode === 'MANUAL' ? 'Manual selection: tick the passengers to include.' : 'All matching passengers are selected across every page. Untick anyone to exclude them.'}</p>
      <ErrorNotice message={resource.error} retry={resource.reload} />
      {resource.loading ? <CampaignLoading /> : !items.length ? <EmptyState title="No matching passengers" description="Try another name, email or phone number." /> : <div className="divide-y rounded-xl border">{items.map((item) => <label key={item._id} className="flex cursor-pointer items-center gap-3 p-3 hover:bg-muted/40"><input aria-label={`Select ${item.email}`} type="checkbox" checked={checked(item._id)} onChange={() => toggle(item._id)} className="h-4 w-4 shrink-0 accent-current" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{item.name || 'Passenger'}</p><p className="break-all text-xs text-muted-foreground">{item.email}</p></div><span className="hidden shrink-0 text-xs text-muted-foreground sm:block">{item.phone}</span></label>)}</div>}
      <Pagination page={page} total={data?.total || 0} onChange={setPage} />
    </DialogContent></Dialog>}
  </>;
}
