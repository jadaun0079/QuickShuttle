import { Button } from "@/components/ui/button";
import { StatusBadge, friendly } from "./RidePlanShared";
import { dateLabel, money } from "./ridePlanAdapters";
import { recordName, recordAmount } from "./operationFormAdapters";
import { Eye, Settings, ShieldCheck, Ticket, User } from "lucide-react";

export function OperationsTable({
  collection,
  rows,
  busy,
  access,
  onOpen,
  onAction,
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[950px] border-collapse text-left text-sm">
          <thead className="border-b border-border bg-slate-50/80 dark:bg-slate-900/60 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-5 py-3.5">Record / Plan</th>
              <th className="px-4 py-3.5">Passenger</th>
              <th className="px-4 py-3.5">
                {collection === "entitlements" ? "Ride Balances" : "Amount"}
              </th>
              <th className="px-4 py-3.5">
                {collection === "ride-reservations" ? "Pickup (IST)" : "Created (IST)"}
              </th>
              <th className="px-4 py-3.5">Reference ID</th>
              <th className="px-4 py-3.5 text-center">Status</th>
              <th className="px-5 py-3.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {rows.map((row) => {
              const amount = recordAmount(row);
              const isFee = collection === "fee-obligations";
              const isEntitlement = collection === "entitlements";
              const canAdjust = isEntitlement && access.can("ride_credit_adjust");
              const canWaive =
                isFee &&
                access.can("ride_fee_waive") &&
                ["ASSESSED", "PARTIALLY_PAID"].includes(row.state);

              return (
                <tr
                  key={row._id}
                  className="group transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-900/50"
                >
                  {/* Record / Plan Details */}
                  <td className="px-5 py-4 align-top">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-foreground text-sm group-hover:text-[#003152] transition-colors">
                          {recordName(row)}
                        </span>
                      </div>
                      <span className="inline-flex items-center rounded bg-muted/80 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                        {friendly(row.fundingType || row.kind || "Ride plan")}
                      </span>
                    </div>
                  </td>

                  {/* Passenger */}
                  <td className="px-4 py-4 align-top">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 font-medium text-foreground">
                        <User className="size-3.5 text-muted-foreground" />
                        <span>{row.passenger?.name || "Passenger record unavailable"}</span>
                      </div>
                      {row.passenger?.phone && (
                        <p className="text-xs text-muted-foreground">{row.passenger.phone}</p>
                      )}
                    </div>
                  </td>

                  {/* Amount or Balances */}
                  <td className="px-4 py-4 align-top">
                    {row.balances ? (
                      <div className="space-y-0.5">
                        <p className="font-bold text-emerald-700 dark:text-emerald-400">
                          {row.balances.available || 0} Available
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {row.balances.reserved || 0} reserved · {row.balances.used || 0} used
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        <p className="font-bold text-foreground">
                          {amount != null ? money(amount) : "—"}
                        </p>
                        {row.paidPaise != null && (
                          <p className="text-[11px] text-muted-foreground">
                            Paid: {money(row.paidPaise)}
                          </p>
                        )}
                      </div>
                    )}
                  </td>

                  {/* Date & Time */}
                  <td className="px-4 py-4 align-top">
                    <div className="space-y-0.5 text-xs">
                      <p className="font-medium text-foreground">
                        {dateLabel(row.leg?.pickupAt || row.createdAt)}
                      </p>
                      {row.leg?.direction && (
                        <p className="text-muted-foreground">
                          {friendly(row.leg.direction)} · {row.leg.seatId || "Open seating"}
                        </p>
                      )}
                    </div>
                  </td>

                  {/* Reference ID */}
                  <td className="px-4 py-4 align-top">
                    <div className="space-y-0.5 text-xs font-mono">
                      {row.pnrNumber ? (
                        <div className="flex items-center gap-1 text-primary font-semibold">
                          <Ticket className="size-3 shrink-0" />
                          <span>{row.pnrNumber}</span>
                        </div>
                      ) : row.providerOrderId ? (
                        <p className="text-slate-600 dark:text-slate-400 truncate max-w-[150px]" title={row.providerOrderId}>
                          {row.providerOrderId}
                        </p>
                      ) : (
                        <p className="text-muted-foreground truncate max-w-[120px]" title={row._id}>
                          {row._id}
                        </p>
                      )}
                    </div>
                  </td>

                  {/* Status */}
                  <td className="px-4 py-4 align-top text-center">
                    <StatusBadge value={row.state || row.status} />
                  </td>

                  {/* Actions */}
                  <td className="px-5 py-4 align-top text-right">
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => onOpen(row)}
                        className="border-slate-200 hover:bg-slate-100 flex items-center gap-1 text-xs"
                      >
                        <Eye className="size-3.5" />
                        <span>Details</span>
                      </Button>

                      {canAdjust && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => onAction({ collection, id: row._id, action: "adjustments" })}
                          className="border-slate-200 hover:bg-slate-100 flex items-center gap-1 text-xs"
                        >
                          <Settings className="size-3.5" />
                          <span>Adjust</span>
                        </Button>
                      )}

                      {canAdjust && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => onAction({ collection, id: row._id, action: "compensation" })}
                          className="border-slate-200 hover:bg-slate-100 text-xs"
                        >
                          <span>Replace</span>
                        </Button>
                      )}

                      {canWaive && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => onAction({ collection, id: row._id, action: "waive" })}
                          className="border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 flex items-center gap-1 text-xs"
                        >
                          <ShieldCheck className="size-3.5" />
                          <span>Waive</span>
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

