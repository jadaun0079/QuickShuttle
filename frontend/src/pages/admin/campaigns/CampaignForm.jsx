import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Save, ArrowRight, Mail, LoaderCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { campaignApi } from '@/lib/api';
import { useCampaignData } from './hooks';
import { CAMPAIGN, EMPTY_FORM, cardClass, fieldClass, countLabel } from './constants';
import { CampaignLoading, ErrorNotice } from './CampaignUi';
import AudiencePicker from './AudiencePicker';
const RichEmailEditor = lazy(() => import('./RichEmailEditor'));
export default function CampaignForm() {
  const { id } = useParams(), navigate = useNavigate();
  const [form, setForm] = useState(EMPTY_FORM), [count, setCount] = useState(0), [saving, setSaving] = useState(false);
  const resource = useCampaignData(async () => {
    const [senders, campaign] = await Promise.all([campaignApi.senders(), id ? campaignApi.detail(id) : Promise.resolve({ data: null })]);
    return { data: { senders: senders.data, campaign: campaign.data } };
  }, [id]);
  useEffect(() => {
    if (!resource.data) return;
    const campaign = resource.data.campaign;
    if (campaign && campaign.status !== CAMPAIGN.DRAFT) { navigate(`/dashboard/campaigns/${id}`, { replace: true }); return; }
    setForm(campaign ? { ...EMPTY_FORM, ...campaign, senderId: campaign.senderId?._id || campaign.senderId || '' } : { ...EMPTY_FORM, senderId: resource.data.senders.find((item) => item.active && item.verifiedAt)?._id || '' });
  }, [resource.data, id, navigate]);
  const update = useCallback((field, value) => setForm((current) => ({ ...current, [field]: value })), []);
  const setHtml = useCallback((html) => update('html', html), [update]);
  const setAudience = useCallback((selection) => setForm((current) => ({ ...current, ...selection })), []);
  const selection = useMemo(() => ({ audience: form.audience, selectionMode: form.selectionMode, selectedIds: form.selectedIds, excludedIds: form.excludedIds }), [form.audience, form.selectionMode, form.selectedIds, form.excludedIds]);
  const save = async (review) => {
    setSaving(true);
    try {
      const result = id ? await campaignApi.update(id, form) : await campaignApi.create(form);
      toast.success('Campaign draft saved');
      navigate(`/dashboard/campaigns/${result.data._id}${review ? '?review=1' : ''}`);
    } catch (error) { toast.error(error.message); }
    finally { setSaving(false); }
  };
  if (resource.loading) return <CampaignLoading />;
  if (resource.error) return <ErrorNotice message={resource.error} retry={resource.reload} />;
  return <div className="space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><Link to="/dashboard/campaigns" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="h-4 w-4" />Campaigns</Link><h1 className="text-2xl font-bold tracking-tight">{id ? 'Edit campaign' : 'Create an email campaign'}</h1><p className="mt-2 text-sm text-muted-foreground">Choose your passengers, craft your message, then review before sending.</p></div><span className="rounded-full border bg-card px-3 py-1.5 text-xs font-semibold">Draft</span></div>
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(280px,350px)]">
      <div className="min-w-0 space-y-5">
        <section className={`${cardClass} space-y-4 p-4 md:p-5`}><div className="flex items-center gap-2"><Mail className="h-5 w-5" /><h2 className="font-semibold">Campaign details</h2></div>
          <label className="block space-y-2 text-sm font-medium"><span>Campaign name <span className="text-destructive">*</span></span><Input aria-label="Campaign name" maxLength={140} value={form.name} onChange={(event) => update('name', event.target.value)} placeholder="e.g. Evening route timing update" /></label>
          <label className="block space-y-2 text-sm font-medium"><span>From</span><select aria-label="Email sender" className={fieldClass} value={form.senderId} onChange={(event) => update('senderId', event.target.value)}><option value="">Choose sender</option>{resource.data?.senders.map((sender) => <option key={sender._id} value={sender._id}>{sender.name} · {sender.email}{!sender.verifiedAt ? ' (Not verified)' : !sender.active ? ' (Disconnected)' : ''}</option>)}</select></label>
          {!resource.data?.senders.length && <p className="text-sm text-muted-foreground">Connect an email provider in <Link to="/dashboard/campaigns/settings" className="font-semibold text-primary underline">Sender settings</Link> first.</p>}
          <label className="block space-y-2 text-sm font-medium"><span>Subject <span className="text-destructive">*</span></span><Input aria-label="Email subject" maxLength={200} value={form.subject} onChange={(event) => update('subject', event.target.value)} placeholder="What should passengers know?" /></label>
          <label className="block space-y-2 text-sm font-medium"><span>Preview text <span className="font-normal text-muted-foreground">(optional)</span></span><Input aria-label="Preview text" maxLength={180} value={form.previewText} onChange={(event) => update('previewText', event.target.value)} placeholder="Short summary shown next to the subject" /></label>
        </section>
        <AudiencePicker value={selection} onChange={setAudience} onCount={setCount} />
        <section className={`${cardClass} space-y-4 p-4 md:p-5`}><div><h2 className="font-semibold">Email message</h2><p className="mt-1 text-xs text-muted-foreground">Format your message, add links and images, or paste an HTML layout.</p></div><Suspense fallback={<CampaignLoading />}><RichEmailEditor value={form.html} onChange={setHtml} /></Suspense></section>
      </div>
      <aside className={`${cardClass} space-y-5 p-5 xl:sticky xl:top-5`}><div className="rounded-xl bg-secondary/20 p-4"><p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Your audience</p><p className="mt-2 text-3xl font-bold text-primary">{countLabel(count)}</p><p className="mt-1 text-sm text-muted-foreground">passengers selected</p></div>
        <div className="space-y-3 text-sm leading-6 text-muted-foreground"><p>Each passenger receives their own email. Recipient addresses are kept private.</p><p>Your message is saved before you review and confirm delivery.</p><p className="text-xs">Open reports are estimates; image privacy settings and scanners can affect them.</p></div>
        <div className="space-y-2"><Button className="w-full rounded-xl" disabled={saving || !count} onClick={() => save(true)}>{saving ? <LoaderCircle className="animate-spin" /> : <ArrowRight />}Review & send</Button><Button variant="outline" className="w-full rounded-xl" disabled={saving} onClick={() => save(false)}><Save />Save draft</Button></div>
      </aside>
    </div>
  </div>;
}
