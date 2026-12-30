import { useCallback, useEffect, useRef, useState } from "react";
import { Archive, Pencil, Trash2 } from "lucide-react";
import { Header } from "@/components/dashboard/Header";
import { Button } from "@/components/ui/button";
import { ridePlansApi } from "@/lib/api";
import { useRidePlanAccess } from "./useRidePlanAccess";
import { Choice, Empty, Failure, Field, Panel, RidePlanNav, StatusBadge } from "./RidePlanShared";
import { dateLabel, listItems } from "./ridePlanAdapters";
import { PolicyEditor } from "./PolicyEditor";
import { ServiceCalendarEditor } from "./ServiceCalendarEditor";
import { policyTypeLabel } from "./policyFormAdapters";

function useRecords(kind, filters) {
  const [data, setData] = useState({ items: [], nextCursor: null }), [paging, setPaging] = useState({ key: "", cursor: "", previous: [] });
  const [loading, setLoading] = useState(true), [error, setError] = useState(null);
  const request = useRef(0);
  const key = JSON.stringify(filters), current = paging.key === key ? paging : { key, cursor: "", previous: [] };
  const load = useCallback(async () => {
    const id = ++request.current; setLoading(true); setError(null);
    try {
      const response = await ridePlansApi[kind]({ ...JSON.parse(key), cursor: current.cursor, limit: 25 });
      if (id === request.current) setData({ ...response.data, items: listItems(response.data) });
    } catch (failure) { if (id === request.current) setError(failure); }
    finally { if (id === request.current) setLoading(false); }
  }, [kind, key, current.cursor]);
  useEffect(() => { void load(); return () => { request.current++; }; }, [load]);
  return { ...data, loading, error, page: current.previous.length + 1, refresh: load,
    next: () => { if (data.nextCursor) setPaging({ key, cursor: data.nextCursor, previous: [...current.previous, current.cursor] }); },
    back: () => { if (current.previous.length) setPaging({ key, cursor: current.previous.at(-1), previous: current.previous.slice(0, -1) }); },
  };
}
const PageControls = ({ resource, label }) => <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
  <p className="text-xs text-muted-foreground">{label} · page {resource.page} · {resource.items.length} records on this page</p>
  <div className="flex gap-2"><Button size="sm" variant="outline" disabled={resource.loading || resource.page === 1} onClick={resource.back}>Previous</Button><Button size="sm" variant="outline" disabled={resource.loading || !resource.nextCursor} onClick={resource.next}>Next</Button></div>
</div>;

export default function RidePolicies() {
  const access = useRidePlanAccess();
  const [tab, setTab] = useState("policies"), [editor, setEditor] = useState(null), [deleteError, setDeleteError] = useState(null), [search, setSearch] = useState(""), [query, setQuery] = useState(""), [status, setStatus] = useState("");
  useEffect(() => { const timer = setTimeout(() => setQuery(search.trim()), 250); return () => clearTimeout(timer); }, [search]);
  const policies = useRecords("policies", { q: tab === "policies" ? query : "", status: tab === "policies" ? status : "" });
  const calendars = useRecords("calendars", { q: tab === "calendars" ? query : "", status: tab === "calendars" ? status : "" });
  const rows = tab === "policies" ? policies.items : calendars.items;
  const refresh = () => { void policies.refresh(); void calendars.refresh(); };
  const deletePolicy = async (record) => {
    if (record.status !== "DRAFT" || !access.can("ride_catalogue_edit") || !window.confirm(`Delete the draft "${record.title || policyTypeLabel(record.type)}"? This cannot be undone.`)) return;
    setDeleteError(null);
    try {
      await ridePlansApi.deletePolicy(record._id, { reason: "Delete unused policy draft" });
      await policies.refresh();
    } catch (failure) { setDeleteError(failure); }
  };
  const archivePolicy = async (record) => {
    if (record.status !== "PUBLISHED" || !access.can("ride_catalogue_edit") || !window.confirm(`Remove "${record.title || policyTypeLabel(record.type)}" from customer policy listings? Existing accepted terms remain unchanged.`)) return;
    setDeleteError(null);
    try {
      await ridePlansApi.archivePolicy(record._id, { reason: "Retire incorrect published policy" });
      await policies.refresh();
    } catch (failure) { setDeleteError(failure); }
  };
  return <div><Header title="Policies & operating calendars" subtitle="Create clear customer terms and named service calendars" />
    <div className="space-y-5 p-4 sm:p-6"><RidePlanNav /><Failure error={access.error || policies.error || calendars.error || deleteError} />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Policy management sections">{[["policies", "Customer policies"], ["calendars", "Operating calendars"]].map(([value, label]) =>
        <Button key={value} variant={tab === value ? "default" : "outline"} aria-pressed={tab === value} onClick={() => { setTab(value); setSearch(""); setQuery(""); setStatus(""); }}>{label}</Button>)}</div>
      <Panel title={tab === "policies" ? "Customer policy versions" : "Operating calendar revisions"}>
        <p className="text-sm text-muted-foreground">{tab === "policies" ? "Write and review customer-facing terms. Save a draft, verify its business details and publish the saved version. Purchased policy versions remain unchanged."
          : "Define genuine shift names and holiday dates for future Flexi calendar builds. Publishing a new revision does not alter existing purchased rides."}</p>
        <div className="grid items-end gap-3 md:grid-cols-[minmax(0,1fr)_14rem_auto]">
          <Field label="Search documents" optional type="search" value={search} help="Search saved names and codes without loading the whole catalogue. Matching results are returned in bounded pages."
            placeholder={tab === "policies" ? "Policy title or type" : "Calendar code"} onChange={(event) => setSearch(event.target.value)} />
          <Choice label="Status" optional value={status} onChange={setStatus} options={[{ value: "", label: "All statuses" }, { value: "DRAFT", label: "Draft" }, { value: "PUBLISHED", label: "Published" }, ...(tab === "policies" ? [{ value: "ARCHIVED", label: "Archived" }] : [])]}
            help="Filter saved records by lifecycle status. Published versions remain read-only." />
          {access.can(tab === "policies" ? "ride_catalogue_edit" : "ride_operations") && <Button onClick={() => setEditor({ type: tab, record: {} })}>{tab === "policies" ? "New policy draft" : "New calendar draft"}</Button>}
        </div>
        {!rows.length && <Empty loading={tab === "policies" ? policies.loading : calendars.loading}>No matching records on this page.</Empty>}
        <div className="grid gap-3 lg:grid-cols-2">{rows.map((record) => <section key={record._id} className="min-w-0 space-y-3 rounded-xl border border-border p-4">
          <div className="flex flex-wrap items-start justify-between gap-2"><h2 className="min-w-0 break-words font-semibold">{tab === "policies" ? record.title || policyTypeLabel(record.type) : record.code}</h2><StatusBadge value={record.status} /></div>
          {tab === "policies" ? <>
            <p className="text-sm text-muted-foreground">{policyTypeLabel(record.type)} · {record.locale === "en" ? "English" : record.locale === "hi" ? "Hindi" : record.locale} · version {record.version}</p>
            <p className="text-xs text-muted-foreground">Effective: {record.effectiveAt ? `${dateLabel(record.effectiveAt)} IST` : "When published"} · Acceptances: {record.acceptanceCount ?? "—"}</p>
            <p className="text-xs">{record.legalConfigured ? "Business details marked verified" : "Business verification pending"}</p>
          </> : <>
            <p className="text-sm text-muted-foreground">Version {record.version} · {record.timezone === "Asia/Kolkata" ? "India Standard Time" : record.timezone}</p>
            <p className="text-sm">{record.shifts?.length || 0} named shifts · {record.holidays?.length || 0} holiday dates</p>
            <p className="break-words text-xs text-muted-foreground">{record.shifts?.map((shift) => shift.key).join(", ") || "No shifts configured"}</p>
          </>}
          <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => setEditor({ type: tab, record })}>
            {record.status === "DRAFT" && access.can(tab === "policies" ? "ride_catalogue_edit" : "ride_operations") ? <><Pencil className="mr-2 h-4 w-4" />Edit draft</> : "View details"}
          </Button>
            {tab === "policies" && record.status === "DRAFT" && access.can("ride_catalogue_edit") && <Button size="icon" variant="outline" title="Delete policy draft" aria-label="Delete policy draft" onClick={() => void deletePolicy(record)}><Trash2 className="h-4 w-4 text-destructive" /></Button>}
            {tab === "policies" && record.status === "PUBLISHED" && access.can("ride_catalogue_edit") && <Button size="icon" variant="outline" title="Archive published policy" aria-label="Archive published policy" onClick={() => void archivePolicy(record)}><Archive className="h-4 w-4 text-destructive" /></Button>}
            {record.status !== "DRAFT" && access.can(tab === "policies" ? "ride_catalogue_edit" : "ride_operations") && <Button size="sm" variant="outline" onClick={() => setEditor({ type: tab, record: { ...record, _id: undefined, status: "DRAFT",
              version: tab === "calendars" ? Number(record.version) + 1 : "" } })}><Pencil className="mr-2 h-4 w-4" />Create next revision</Button>}
          </div>
        </section>)}</div>
        <PageControls resource={tab === "policies" ? policies : calendars} label={tab === "policies" ? "Policies" : "Calendars"} />
      </Panel>
      {editor?.type === "policies" && <PolicyEditor key={editor.record._id || `new-policy-${editor.record.version}`} policy={editor.record} canEdit={access.can("ride_catalogue_edit")} canPublish={access.can("ride_policy_publish")} onClose={() => setEditor(null)} onSaved={refresh} />}
      {editor?.type === "calendars" && <ServiceCalendarEditor key={editor.record._id || `new-calendar-${editor.record.version}`} calendar={editor.record} canEdit={access.can("ride_operations")} onClose={() => setEditor(null)} onSaved={refresh} />}
    </div>
  </div>;
}
