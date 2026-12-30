import { Button } from "@/components/ui/button";
import { Empty, Panel, RecordSummary, StatusBadge, friendly } from "./RidePlanShared";
import { dateLabel, listItems, money } from "./ridePlanAdapters";

const amounts = [["grossPackSalesPaise", "Gross product sales"], ["unallocatedReceiptsPaise", "Unallocated net receipts"], ["refundsCompletedPaise", "Completed refunds"], ["refundsPendingPaise", "Refunds not completed"], ["outstandingFeesPaise", "Outstanding cancellation fees"], ["cancellationFeeBasePaise", "Collected fee base"], ["cancellationFeeTaxPaise", "Collected fee tax"]];
export function ReadinessSummary({ data }) {
  if (!data) return <Empty loading />;
  return <Panel title="Launch readiness"><div className="flex flex-wrap items-center justify-between gap-3"><StatusBadge value={data.ready ? "READY" : "CONFIGURATION_NEEDED"} /><p className="text-xs text-muted-foreground">Publishing a product and enabling passenger sales are separate checks.</p></div>
    {data.missing?.length ? <ul className="list-disc space-y-2 pl-5 text-sm">{data.missing.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="text-sm">The current server readiness checks passed.</p>}
    {data.capabilities && <details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm">Deployment capabilities</summary><div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(data.capabilities).filter(([, value]) => typeof value === "boolean").map(([key, value]) => <div key={key} className="flex items-center justify-between gap-2 rounded bg-muted p-2 text-xs"><span>{friendly(key)}</span><span className="font-semibold">{value ? "Enabled" : "Disabled"}</span></div>)}</div></details>}
    <p className="text-xs text-muted-foreground">Readiness is informational. This page does not enable feature flags or certify real provider/device delivery.</p>
  </Panel>;
}
export function RideReportContent({ type, data, onRefundSelect, canRecover }) {
  if (!data) return <Empty loading />;
  if (type === "summary") return <div className="space-y-4"><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{amounts.map(([key, label]) => <div key={key} className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-semibold">{data[key] == null ? "—" : money(data[key])}</p></div>)}</div>
    <Panel title="Ride usage"><RecordSummary value={data.usage || {}} /></Panel>
    <div className="grid gap-3 sm:grid-cols-2"><Panel title="Operator cancellations"><p className="text-2xl font-semibold">{data.operatorCancellations ?? "—"}</p></Panel><Panel title="Credit ledger exceptions"><p className="text-2xl font-semibold">{data.ledgerExceptions?.length ?? "—"}</p>{data.ledgerExceptions?.length > 0 && <RecordSummary value={data.ledgerExceptions} />}</Panel></div>
    <p className="text-xs text-muted-foreground">Refunds not completed include requested, processing and failed/manual-review operations. Review their states before retrying.</p></div>;
  if (type === "exceptions") return <div className="space-y-4">{[["purchases", "Payment / fulfilment exceptions"], ["refunds", "Refund exceptions"], ["notifications", "Notification delivery exceptions"]].map(([key, title]) => <Panel key={key} title={title}>
    {!data[key]?.length ? <p className="text-sm text-muted-foreground">No current exceptions in this bounded result.</p> : data[key].map((row) => <div key={row._id} className="space-y-3 rounded-lg border p-3"><RecordSummary value={row} />{key === "refunds" && canRecover && <Button size="sm" variant="outline" onClick={() => onRefundSelect(row._id)}>Review recovery for this refund</Button>}</div>)}
  </Panel>)}</div>;
  const rows = listItems(data);
  return rows.length ? <div className="grid gap-4 lg:grid-cols-2">{rows.map((row) => <Panel key={row._id} title={type === "audit" ? friendly(row.action) : type === "refunds" ? money(row.amountPaise) : friendly(row.kind)}>
    <div className="flex flex-wrap items-center justify-between gap-3"><StatusBadge value={row.state || row.status || "RECORDED"} /><span className="text-xs text-muted-foreground">{dateLabel(row.createdAt || row.expiresAt)}</span></div>
    {row.reason && <p className="text-sm">{row.reason}</p>}{row.lastError && <p className="break-words text-sm text-destructive">{row.lastError}</p>}
    <RecordSummary value={row} />
    {type === "refunds" && canRecover && ["REQUESTED", "PROCESSING", "FAILED", "MANUAL_REVIEW"].includes(row.state) && <Button variant="outline" onClick={() => onRefundSelect(row._id)}>Review refund recovery</Button>}
  </Panel>)}</div> : <Empty>No matching report records.</Empty>;
}
