import { useCallback, useEffect, useRef, useState } from "react";
import { Header } from "@/components/dashboard/Header";
import { Button } from "@/components/ui/button";
import { ridePlansApi } from "@/lib/api";
import { useRidePlanAccess } from "./useRidePlanAccess";
import { Choice, Failure, Panel, RidePlanNav } from "./RidePlanShared";
import { FinancePolicyEditor } from "./FinancePolicyEditor";
import { ReadinessSummary, RideReportContent } from "./RideReportContent";
import { RecoveryControls } from "./RecoveryControls";

const reportTypes = [{ value: "summary", label: "Financial & usage summary" }, { value: "exceptions", label: "Exceptions needing attention" }, { value: "refunds", label: "Refund operations" }, { value: "utilisation", label: "Pack utilisation" }, { value: "audit", label: "Audit history" }];
export default function RideReports() {
  const access = useRidePlanAccess();
  const [type, setType] = useState("summary"), [data, setData] = useState(null), [readiness, setReadiness] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(null), [refundSelection, setRefundSelection] = useState({ id: "", version: 0 });
  const sequence = useRef(0), recoveryRef = useRef(null);
  const load = useCallback(async (cursor = null) => {
    const request = ++sequence.current; setBusy(true); setError(null);
    try {
      const [report, ready] = await Promise.all([ridePlansApi.reports({ type, cursor, limit: 25 }), ridePlansApi.readiness()]);
      if (request === sequence.current) {
        setData((old) => cursor && old?.items ? { ...report.data, items: [...old.items, ...report.data.items] } : report.data);
        setReadiness(ready.data);
      }
    } catch (failure) { if (request === sequence.current) setError(failure); } finally { if (request === sequence.current) setBusy(false); }
  }, [type]);
  useEffect(() => { setData(null); void load(); return () => { sequence.current += 1; }; }, [load]);
  const exportReport = async () => {
    setBusy(true); setError(null);
    try {
      const response = await ridePlansApi.exportReport({ type });
      const url = URL.createObjectURL(new Blob([JSON.stringify(response.data, null, 2)], { type: "application/json" }));
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = `ride-plans-${type}.json`; anchor.click(); URL.revokeObjectURL(url);
    } catch (failure) { setError(failure); } finally { setBusy(false); }
  };
  const selectRefund = (id) => { setRefundSelection((old) => ({ id, version: old.version + 1 })); recoveryRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); };
  return <div><Header title="Reports & readiness" subtitle="Monitor product receipts, ride usage, fees, refunds and operational exceptions" /><div className="space-y-5 p-4 sm:p-6"><RidePlanNav /><Failure error={error || access.error} />
    <ReadinessSummary data={readiness} />
    <Panel><div className="flex flex-wrap items-end justify-between gap-3"><Choice label="Report" help="Summary separates receipts, fees and refunds. Other views show bounded records and exceptions; load additional pages where available." value={type} onChange={setType} options={reportTypes} /><div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={() => load()}>{busy ? "Loading…" : "Refresh"}</Button>{access.can("ride_reports_read") && <Button variant="outline" disabled={busy} onClick={exportReport}>Export redacted JSON</Button>}</div></div>
      <RideReportContent type={type} data={data} canRecover={access.can("ride_finance_refund")} onRefundSelect={selectRefund} />
      {data?.nextCursor && <Button variant="outline" disabled={busy} onClick={() => load(data.nextCursor)}>Load more report records</Button>}
    </Panel>
    <Panel title="Driver attribution stays separate"><p className="text-sm text-muted-foreground">All V2 ride-plan receipts, including V2 paid dated rides, are currently excluded from existing payable driver earnings. The current server report records no automated new-product payouts. Legacy booking-time driver earnings remain governed by their existing flow.</p></Panel>
    {access.can("ride_reports_read") && <FinancePolicyEditor canConfigure={access.can("ride_finance_refund")} />}
    {(access.can("ride_finance_refund") || access.can("ride_operations")) && <div ref={recoveryRef}><RecoveryControls selectedRefundId={refundSelection.id} selectionVersion={refundSelection.version} canRefund={access.can("ride_finance_refund")} canRunJobs={access.can("ride_operations")} onSaved={() => load()} /></div>}
  </div></div>;
}
