import { CreditCard, CheckCircle, RefreshCcw } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"

export function PaymentSummaryCards({ summary }) {
  return (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Card className="border-border bg-card">
            <CardContent className="flex items-center gap-4 p-5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                <CreditCard className="h-6 w-6 text-primary" />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Total revenue
                </p>
                <p className="text-xl font-bold tabular-nums text-foreground">
                  ₹{summary.totalRevenue.toLocaleString("en-IN")}
                </p>
              </div>
            </CardContent>
          </Card>
          <Card className="border-border bg-card">
            <CardContent className="flex items-center gap-4 p-5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10">
                <CheckCircle className="h-6 w-6 text-emerald-600" />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Today (success)
                </p>
                <p className="text-xl font-bold tabular-nums text-foreground">
                  ₹{summary.todayRevenue.toLocaleString("en-IN")}
                </p>
              </div>
            </CardContent>
          </Card>
          <Card className="border-border bg-card">
            <CardContent className="flex items-center gap-4 p-5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-rose-500/10">
                <RefreshCcw className="h-6 w-6 text-rose-600" />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Processing / failed refunds
                </p>
                <p className="text-xl font-bold tabular-nums text-foreground">{summary.pendingRefunds} / {summary.failedRefunds}</p>
              </div>
            </CardContent>
          </Card>
        </div>

  )
}
