import { memo, useState } from 'react';
import { SlidersHorizontal, Save, LoaderCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { campaignApi } from '@/lib/api';
import { useCampaignData, useDebounced } from './hooks';
import { cardClass, fieldClass, EMPTY_AUDIENCE } from './constants';
import { ErrorNotice } from './CampaignUi';
import RecipientPreview from './RecipientPreview';
function AudiencePicker({ value, onChange, onCount, allowSave = true }) {
  const [tripSearch, setTripSearch] = useState(''), [filterName, setFilterName] = useState(''), [saving, setSaving] = useState(false);
  const search = useDebounced(tripSearch);
  const meta = useCampaignData(async () => {
    const [metadata, filters] = await Promise.all([campaignApi.metadata(), campaignApi.filters()]);
    return { data: { ...metadata.data, filters: filters.data } };
  });
  const trips = useCampaignData(() => campaignApi.trips(search, value.audience.tripId), [search, value.audience.tripId], 0, value.audience.segment === 'TRIP');
  const change = (patch) => { onCount?.(0); onChange({ ...value, audience: { ...value.audience, ...patch }, selectedIds: [], excludedIds: [] }); };
  const setAudience = (audience) => { onCount?.(0); onChange({ ...value, audience: { ...EMPTY_AUDIENCE, ...audience }, selectedIds: [], excludedIds: [] }); };
  const save = async () => {
    setSaving(true);
    try { await campaignApi.saveFilter({ name: filterName, audience: value.audience }); toast.success('Recipient filter saved'); setFilterName(''); meta.reload(); }
    catch (error) { toast.error(error.message); }
    finally { setSaving(false); }
  };
  return <section className={`${cardClass} space-y-4 p-4 md:p-5`}>
    <div className="flex items-center gap-2"><SlidersHorizontal className="h-5 w-5 text-primary" /><h2 className="font-semibold">Recipients</h2></div>
    <ErrorNotice message={meta.error} retry={meta.reload} />
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="space-y-2 text-sm font-medium"><span>Audience filter</span><select aria-label="Audience filter" className={fieldClass} value={value.audience.segment} onChange={(event) => change({ segment: event.target.value, tripId: '', travelDate: '' })}>
        {!meta.data && <option value="ALL">All passengers</option>}{meta.data?.segments.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
      </select></label>
      <label className="space-y-2 text-sm font-medium"><span>Use a saved filter</span><select aria-label="Use a saved filter" className={fieldClass} value="" onChange={(event) => { const item = meta.data.filters.find((entry) => entry._id === event.target.value); if (item) setAudience(item.audience); }}><option value="">Choose saved filter</option>{meta.data?.filters?.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>
    </div>
    <p className="text-xs leading-5 text-muted-foreground">{meta.data?.segments.find((item) => item.key === value.audience.segment)?.description}</p>
    {value.audience.segment === 'TRIP' && <div className="grid gap-3 rounded-xl border bg-muted/30 p-3 sm:grid-cols-2">
      <label className="space-y-2 text-sm"><span>Find a route or bus</span><Input aria-label="Find trip route" placeholder="Search route or bus number" value={tripSearch} onChange={(event) => { setTripSearch(event.target.value); if (value.audience.tripId) change({ tripId: '' }); }} /></label>
      <label className="space-y-2 text-sm"><span>Journey date (optional)</span><input aria-label="Journey date" type="date" className={fieldClass} value={value.audience.travelDate || ''} onChange={(event) => change({ travelDate: event.target.value })} /></label>
      <label className="space-y-2 text-sm sm:col-span-2"><span>Trip</span><select aria-label="Trip" className={fieldClass} value={value.audience.tripId || ''} onChange={(event) => change({ tripId: event.target.value })}><option value="">{trips.loading ? 'Loading trips…' : 'Select a trip'}</option>{trips.data?.map((trip) => <option key={trip._id} value={trip._id}>{trip.routeId?.name || 'Route'} · {new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(trip.departureDate))} · {trip.busId?.busNumber || trip._id.slice(-6)}{trip.isEnabled === false ? ' (Off)' : ''}</option>)}</select></label>
      <ErrorNotice message={trips.error} retry={trips.reload} />
    </div>}
    <details className="rounded-xl border p-3"><summary className="cursor-pointer text-sm font-medium">Refine by city or signup date</summary><div className="mt-3 grid gap-3 sm:grid-cols-3">
      <label className="space-y-1 text-xs text-muted-foreground"><span>City (exact name)</span><Input aria-label="Recipient city" value={value.audience.city || ''} onChange={(event) => change({ city: event.target.value })} placeholder="All cities" /></label>
      {[['joinedFrom', 'Joined from'], ['joinedTo', 'Joined until']].map(([key, label]) => <label key={key} className="space-y-1 text-xs text-muted-foreground"><span>{label}</span><input aria-label={label} type="date" className={fieldClass} value={value.audience[key] || ''} onChange={(event) => change({ [key]: event.target.value })} /></label>)}
    </div></details>
    <RecipientPreview value={value} onChange={onChange} onCount={onCount} enabled={value.audience.segment !== 'TRIP' || Boolean(value.audience.tripId)} />
    {allowSave && <div className="flex gap-2"><Input aria-label="Filter name" placeholder="Save this filter as…" value={filterName} maxLength={100} onChange={(event) => setFilterName(event.target.value)} /><Button type="button" variant="outline" disabled={saving || !filterName.trim() || (value.audience.segment === 'TRIP' && !value.audience.tripId)} onClick={save}>{saving ? <LoaderCircle className="animate-spin" /> : <Save />}Save filter</Button></div>}
  </section>;
}
export default memo(AudiencePicker);
