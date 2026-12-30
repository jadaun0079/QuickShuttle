import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import LegalLayout from "@/components/LegalLayout";
import { ridePlansApi } from "@/lib/api";
import { dateLabel } from "@/pages/admin/ridePlans/ridePlanAdapters";
import { RidePlanFeeCalculator } from "./RidePlanFeeCalculator";

const titles = { "ride-pack": "Ride Pack Terms & Fair Usage", flexi: "Flexi Pass Terms", cancellation: "Ride Plan Cancellation, Rescheduling & Refunds", privacy: "Ride Plan Privacy Notice", "general-terms": "Ride Plan General Terms", faq: "How Ride Plans Work" };
export default function RidePlanPolicy({ policyType }) {
  const params = useParams(), [query, setQuery] = useSearchParams();
  const type = policyType || params.type;
  const locale = query.get("locale") === "hi" ? "hi" : "en", version = query.get("version") || "";
  const [state, setState] = useState({ loading: true, policy: null, error: null });
  useEffect(() => {
    let active = true;
    setState({ loading: true, policy: null, error: null });
    ridePlansApi.publicPolicy(type, { locale, version }).then((response) => { if (active) setState({ loading: false, policy: response.data, error: null }); })
      .catch((error) => { if (active) setState({ loading: false, policy: null, error }); });
    return () => { active = false; };
  }, [type, locale, version]);
  return <LegalLayout title={titles[type] || "Ride Plan Policy"} subtitle={state.policy ? `Version ${state.policy.version} · Effective ${dateLabel(state.policy.effectiveAt)}` : "Versioned customer information"}>
    <section className="space-y-5 rounded-2xl border bg-white p-5 sm:p-6">
      <nav className="flex flex-wrap gap-3 text-sm font-semibold" aria-label="Ride plan policies">{Object.entries(titles).map(([key, title]) => <Link className="underline" key={key} to={`/ride-plan-policies/${key}?locale=${locale}`}>{title}</Link>)}</nav>
      <label className="flex items-center gap-3 text-sm">Language<select className="rounded-lg border px-3 py-2" value={locale} onChange={(e) => {
        const next = new URLSearchParams(query);
        next.set("locale", e.target.value);
        if (state.policy?.version) next.set("version", state.policy.version);
        setQuery(next);
      }}><option value="en">English</option><option value="hi">हिन्दी</option></select></label>
      {state.loading ? <p role="status">Loading published policy…</p> : state.error ? <p role="alert">This policy version is not available for publication yet. Your purchased terms remain available through your ticket or support. {state.error.message}</p> : <article className="whitespace-pre-wrap break-words text-sm leading-7 text-slate-700">{state.policy.body}</article>}
      {state.policy && <p className="text-xs text-slate-500">Document version {state.policy.version} · {state.policy.locale}. An exact purchased version can be opened using the version link shown in the Passenger App.</p>}
      {type === "faq" && state.policy && <RidePlanFeeCalculator locale={locale} />}
      <p className="text-sm">Legacy tickets retain their purchased policy and stored validity. Ride-pack purchase confirmations are separate from dated, boardable ride tickets.</p>
      <Link to="/download" className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 py-2 font-semibold text-primary-foreground">Open the Passenger App to book</Link>
    </section>
  </LegalLayout>;
}
