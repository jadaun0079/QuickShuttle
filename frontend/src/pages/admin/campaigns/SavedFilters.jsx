import { useState } from 'react';
import { SlidersHorizontal, Trash2, Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { campaignApi } from '@/lib/api';
import { useCampaignData } from './hooks';
import { EMPTY_FORM, cardClass } from './constants';
import { CampaignLoading, EmptyState, ErrorNotice, ConfirmAction } from './CampaignUi';
import AudiencePicker from './AudiencePicker';
export default function SavedFilters() {
  const [creating, setCreating] = useState(false), [name, setName] = useState(''), [value, setValue] = useState(EMPTY_FORM), [busy, setBusy] = useState(false), [deleting, setDeleting] = useState(null);
  const resource = useCampaignData(() => campaignApi.filters());
  const save = async () => {
    setBusy(true);
    try { await campaignApi.saveFilter({ name, audience: value.audience }); toast.success('Filter saved'); setCreating(false); setName(''); resource.reload(); }
    catch (error) { toast.error(error.message); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    try { await campaignApi.deleteFilter(deleting._id); toast.success('Filter removed'); setDeleting(null); resource.reload(); }
    catch (error) { toast.error(error.message); }
    finally { setBusy(false); }
  };
  return <div className="space-y-5"><div className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-bold">Saved recipient filters</h1><p className="mt-2 text-sm text-muted-foreground">Reuse audience rules. Matching passengers are calculated when you use a filter.</p></div><Button onClick={() => setCreating(!creating)}><Plus />{creating ? 'Close filter builder' : 'Create filter'}</Button></div>
    <ErrorNotice message={resource.error} retry={resource.reload} />
    {creating && <div className="space-y-4"><div className="flex flex-wrap gap-3"><Input aria-label="Saved filter name" className="min-w-40 flex-1" placeholder="e.g. Passengers inactive for a week" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} /><Button disabled={busy || !name.trim()} onClick={save}>Save filter</Button></div><AudiencePicker value={value} onChange={setValue} allowSave={false} /></div>}
    {resource.loading ? <CampaignLoading /> : !resource.data?.length ? <section className={cardClass}><EmptyState title="No saved filters yet" description="Save your commonly used audiences here or while creating a campaign." /></section> : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{resource.data.map((item) => <article key={item._id} className={`${cardClass} space-y-4 p-5`}><div className="flex items-start justify-between gap-3"><SlidersHorizontal className="h-5 w-5 text-primary" /><Button aria-label={`Delete ${item.name}`} variant="ghost" size="icon-sm" onClick={() => setDeleting(item)}><Trash2 /></Button></div><h2 className="break-words font-semibold">{item.name}</h2><p className="text-xs text-muted-foreground">{item.audience.segment.replaceAll('_', ' ')}{item.audience.city ? ` · ${item.audience.city}` : ''}</p><Button variant="outline" size="sm" onClick={() => { setValue({ ...EMPTY_FORM, audience: item.audience }); setCreating(true); setName(`${item.name.slice(0, 90)} (copy)`); }}>Preview audience</Button></article>)}</div>}
    {deleting && <ConfirmAction title="Remove this saved filter?" description="Existing campaign audiences are preserved." label="Remove filter" busy={busy} onClose={() => setDeleting(null)} onConfirm={remove} />}
  </div>;
}
