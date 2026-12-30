import { RefreshCcw, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { Link } from "react-router-dom"
import { PAYMENT_STATUS, REFUND_STATUS, canRefundTransaction, getRefundDisplay, isRidePlanTransaction } from "./paymentConstants"

const formatPhone = (raw) => {
  const digits = String(raw ?? "").replace(/\D/g, "")
  if (!digits) return "—"
  if (digits.length === 10) return `+91 ${digits}`
  if (digits.length === 12 && digits.startsWith("91")) return `+91 ${digits.slice(2)}`
  return `+${digits}`
}

const statusBadgeClass = {
  [PAYMENT_STATUS.SUCCESS]: "bg-emerald-500/10 text-emerald-700 border-emerald-500/20",
  [PAYMENT_STATUS.PENDING]: "bg-amber-500/10 text-amber-800 border-amber-500/20",
  [PAYMENT_STATUS.REFUNDED]: "bg-sky-500/10 text-sky-800 border-sky-500/20",
  [PAYMENT_STATUS.PARTIAL_REFUND]: "bg-sky-500/10 text-sky-800 border-sky-500/20",
  [PAYMENT_STATUS.FAILED]: "bg-destructive/10 text-destructive border-destructive/20",
}

export function PaymentTransactionsTable({ transactions, loading, onRefund, onDelete }) {
  return (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead>Date</TableHead>
                    <TableHead>User / phone</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Transaction ID</TableHead>
                    <TableHead>Payment status</TableHead>
                    <TableHead>Refund status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={7} className="h-28 text-center text-muted-foreground">
                        Loading transactions…
                      </TableCell>
                    </TableRow>
                  ) : transactions.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="h-28 text-center text-muted-foreground">
                        No transactions found for the current filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    transactions.map((tx) => {
                      const st = String(tx.status || "").toLowerCase()
                      const refundState = getRefundDisplay(tx)
                      return (
                        <TableRow key={tx._id}>
                          <TableCell className="text-sm text-muted-foreground">
                            {new Date(tx.createdAt).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })}
                          </TableCell>
                          <TableCell>
                            <div className="font-medium text-foreground">{tx.userId?.name || "N/A"}</div>
                            <div className="text-xs text-muted-foreground">
                              {tx.userId?.phone ? formatPhone(tx.userId.phone) : "—"}
                            </div>
                          </TableCell>
                          <TableCell className="font-semibold tabular-nums">₹{tx.amount}<p className="text-xs font-normal text-muted-foreground">{tx.targetType || "Legacy booking"}</p>{tx.allocations?.length > 0 && <p className="text-xs font-normal text-muted-foreground">Original sources: {tx.allocations.map((item) => item.source || item.type).filter(Boolean).join(", ")}</p>}</TableCell>
                          <TableCell className="max-w-[200px] truncate font-mono text-xs text-muted-foreground">
                            {tx.phonePeTransactionId || tx.phonePeMerchantTransactionId || "—"}
                          </TableCell>
                          <TableCell>
                            <span
                              className={cn(
                                "inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                                statusBadgeClass[st] || "bg-muted text-muted-foreground border-border",
                              )}
                            >
                              {tx.status}
                            </span>
                          </TableCell>
                          <TableCell className="min-w-48 max-w-72">
                            <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold", refundState.className)}>
                              {refundState.label}
                            </span>
                            {tx.refund && <div className="mt-1 text-xs text-muted-foreground">₹{tx.refund.amount} · {tx.refund.attempts || 0} attempts</div>}
                            {tx.refundedAmount > 0 && <div className="text-xs text-muted-foreground">Refunded: ₹{tx.refundedAmount}</div>}
                            {tx.refund?.reference && <div className="break-all font-mono text-xs text-muted-foreground">{tx.refund.reference}</div>}
                            {tx.refund?.lastError && <p className="mt-1 break-words text-xs text-destructive">{tx.refund.lastError}</p>}
                            {tx.refundDeferred && tx.refundDueAt && <div className="mt-1 text-xs text-muted-foreground">Due: {new Date(tx.refundDueAt).toLocaleString()}</div>}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              {canRefundTransaction(tx) ? (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-sky-600"
                                  title={tx.refundStatus === REFUND_STATUS.FAILED ? "Retry refund" : "Refund to original payment method"}
                                  onClick={() => onRefund(tx)}
                                >
                                  <RefreshCcw className="h-4 w-4" />
                                </Button>
                              ) : null}
                              {isRidePlanTransaction(tx) ? <Button asChild size="sm" variant="outline"><Link to="/dashboard/ride-plans/reports">Inspect financial target</Link></Button> : <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-destructive hover:text-destructive"
                                title="Delete log"
                                onClick={() => onDelete(tx._id)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>}
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </div>
  )
}
