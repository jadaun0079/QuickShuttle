import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ridePlansApi } from "@/lib/api";
import { Failure, Panel, RecordSummary, StatusBadge, friendly } from "./RidePlanShared";
import { dateLabel, money } from "./ridePlanAdapters";
import { recordName, recordAmount } from "./operationFormAdapters";

const Info = ({ label, children }) => <div className="min-w-0"><dt className="mb-1 text-xs text-muted-foreground">{label}</dt><dd className="break-words text-sm">{children ?? "—"}</dd></div>;
export function OperationDetails({ record }) {
  const person = record.passenger, leg = record.leg, balances = record.balances;
  const [ledger, setLedger] = useState(record.ledger || []), [cursor, setCursor] = useState(record.ledgerNextCursor || null), [ledgerBusy, setLedgerBusy] = useState(false), [ledgerError, setLedgerError] = useState(null);
  const sequence = useRef(0);
  useEffect(() => { setLedger(record.ledger || []); setCursor(record.ledgerNextCursor || null); setLedgerError(null); setLedgerBusy(false); return () => { sequence.current += 1; }; }, [record._id, record.ledger, record.ledgerNextCursor]);
  const loadLedger = async () => {
    if (!cursor || ledgerBusy) return;
    const request = ++sequence.current; setLedgerBusy(true); setLedgerError(null);
    try {
      const response = await ridePlansApi.record("entitlements", record._id, { cursor, limit: 25 });
      if (request === sequence.current) {
        setLedger((old) => [...new Map([...old, ...(response.data?.ledger || [])].map((entry) => [String(entry._id), entry])).values()]);
        setCursor(response.data?.ledgerNextCursor || null);
      }
    } catch (failure) { if (request === sequence.current) setLedgerError(failure); }
    finally { if (request === sequence.current) setLedgerBusy(false); }
  };
  return <div className="space-y-5">
    <Panel title={recordName(record)}><dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <Info label="State"><StatusBadge value={record.state || record.status} /></Info>
      <Info label="Passenger">{person?.name || "Passenger record unavailable"}{person?.phone && <p>{person.phone}</p>}{person?.email && <p>{person.email}</p>}</Info>
      <Info label="Record ID">{record._id}</Info><Info label="Passenger ID">{record.ownerId}</Info>
      <Info label="Created (IST)">{dateLabel(record.createdAt)}</Info>
      {recordAmount(record) != null && <Info label="Amount">{money(recordAmount(record))}</Info>}
      {record.providerOrderId && <Info label="Payment order reference">{record.providerOrderId}</Info>}
      {record.providerTransactionId && <Info label="Provider transaction reference">{record.providerTransactionId}</Info>}
      {record.pnrNumber && <Info label="Ticket PNR">{record.pnrNumber}</Info>}
      {record.validFrom && <Info label="Valid from (IST)">{dateLabel(record.validFrom)}</Info>}
      {record.expiresAt && <Info label="Expires at (IST, exclusive)">{dateLabel(record.expiresAt)}</Info>}
      {record.capturedPaise != null && <Info label="Captured payment">{money(record.capturedPaise)}</Info>}
      {record.refundPaise != null && <Info label="Recorded refunded amount">{money(record.refundPaise)}</Info>}
      {record.paidPaise != null && <Info label="Fee paid">{money(record.paidPaise)}</Info>}
    </dl></Panel>
    {balances && <Panel title="Ride balances"><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">{Object.entries(balances).map(([key, value]) => <div key={key} className="rounded-lg bg-muted p-3"><p className="text-xs text-muted-foreground">{friendly(key)}</p><p className="text-xl font-semibold">{value}</p></div>)}</div><p className="text-xs text-muted-foreground">Scheduled Flexi benefits are dated reservations, so a zero available credit balance is not proof the pass is unusable.</p></Panel>}
    {leg && <Panel title="Dated journey"><RecordSummary value={{ direction: leg.direction, serviceDate: leg.serviceDateKey, pickupAt: leg.pickupAt, dropAt: leg.dropAt, pickup: leg.pickupStop?.name || leg.pickupStopKey, drop: leg.dropStop?.name || leg.dropStopKey, seat: leg.seatId || "Open seating", shift: leg.shiftKey, journeyInstanceId: leg.journeyInstanceId }} /></Panel>}
    {record.lastError && <p role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive">{record.lastError}</p>}
    {record.ledger && <Panel title="Credit activity"><Failure error={ledgerError} /><RecordSummary value={ledger} /><p className="text-xs text-muted-foreground">{ledger.length} entries loaded · {cursor ? "Older history is available in bounded pages." : "All available entries loaded."}</p>{cursor && <Button variant="outline" disabled={ledgerBusy} onClick={loadLedger}>{ledgerBusy ? "Loading…" : "Load older credit activity"}</Button>}</Panel>}
    {record.refunds?.length > 0 && <Panel title="Refund operations"><RecordSummary value={record.refunds} /><p className="text-xs text-muted-foreground">Requested or processing does not mean money has reached the original payment source.</p></Panel>}
    <details className="rounded-xl border p-4"><summary className="cursor-pointer text-sm font-medium">Purchased terms, sources and additional record details</summary><div className="mt-4"><RecordSummary value={record} /></div></details>
  </div>;
}
