import { Activity, CalendarRange, IndianRupee, RotateCcw, XCircle } from "lucide-react"
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"

const RANGE_OPTIONS = [
  { key: "day", label: "Day" },
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
  { key: "year", label: "Year" },
]

const STATUS_OPTIONS = [
  { key: "all", label: "All" },
  { key: "success", label: "Success" },
  { key: "cancelled", label: "Cancelled" },
  { key: "refunded", label: "Refund" },
]

const currencyFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
})

const compactCurrencyFormatter = new Intl.NumberFormat("en-IN", {
  notation: "compact",
  maximumFractionDigits: 1,
})

function MetricPill({ icon: Icon, label, value, tone }) {
  return (
    <div className="rounded-2xl border border-border bg-white/80 p-3 shadow-sm">
      <div className="flex items-center gap-3">
        <div className={cn("flex h-10 w-10 items-center justify-center rounded-xl", tone)}>
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {label}
          </p>
          <p className="truncate text-base font-black text-foreground">{value}</p>
        </div>
      </div>
    </div>
  )
}

function SegmentedFilter({ label, value, options, onChange }) {
  return (
    <div className="space-y-1.5">
      <p className="px-1 text-[10px] font-black uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <div className="flex flex-wrap gap-1 rounded-2xl border border-border bg-slate-50 p-1">
        {options.map((option) => {
          const active = value === option.key
          return (
            <button
              key={option.key}
              type="button"
              onClick={() => onChange(option.key)}
              className={cn(
                "rounded-xl px-3 py-1.5 text-xs font-bold transition",
                active
                  ? "bg-white text-primary shadow-sm ring-1 ring-border"
                  : "text-muted-foreground hover:bg-white/70 hover:text-foreground",
              )}
            >
              {option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null

  const row = payload[0]?.payload || {}
  return (
    <div className="min-w-[210px] rounded-2xl border border-border bg-white p-4 shadow-xl">
      <p className="mb-3 text-sm font-black text-foreground">{label}</p>
      <div className="space-y-2 text-xs">
        <div className="flex justify-between gap-4">
          <span className="text-muted-foreground">Transactions</span>
          <span className="font-bold text-foreground">{row.bookings || 0}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-muted-foreground">Revenue</span>
          <span className="font-bold text-primary">{currencyFormatter.format(row.revenue || 0)}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-muted-foreground">Refund</span>
          <span className="font-bold text-destructive">
            {currencyFormatter.format(row.refundAmount || 0)}
          </span>
        </div>
        <div className="border-t border-border pt-2 text-muted-foreground">
          Success {row.success || 0} · Cancelled {row.cancelled || 0} · Refunds {row.refunds || 0}
        </div>
      </div>
    </div>
  )
}

function LegendRow({ payments }) {
  const items = [
    { label: "Successful payments", value: payments?.success || 0, dot: "bg-emerald-500" },
    { label: "Cancelled / failed", value: payments?.cancelled || 0, dot: "bg-rose-500" },
    { label: "Refunded", value: payments?.refunded || 0, dot: "bg-amber-500" },
  ]

  return (
    <div className="grid gap-2 border-t border-border pt-4 sm:grid-cols-3">
      {items.map((item) => (
        <div key={item.label} className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <span className={cn("h-2.5 w-2.5 rounded-full", item.dot)} />
          <span className="font-semibold">{item.label}</span>
          <span className="font-black text-foreground">{item.value.toLocaleString("en-IN")}</span>
        </div>
      ))}
    </div>
  )
}

export function BookingChart({ filters, trend, payments, onFilterChange }) {
  const data = trend?.data || []
  const totalTransactions = data.reduce((sum, item) => sum + (item.bookings || 0), 0)
  const totalRevenue = data.reduce((sum, item) => sum + (item.revenue || 0), 0)
  const totalRefunds = data.reduce((sum, item) => sum + (item.refundAmount || 0), 0)

  return (
    <Card className="overflow-hidden border-border bg-card shadow-sm">
      <CardHeader className="space-y-5">
        <div className="flex flex-col gap-4 2xl:flex-row 2xl:items-start 2xl:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <CalendarRange className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-xl font-black text-foreground">
                  {trend?.title || "Payment Trend"}
                </CardTitle>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  Revenue, refunds and payment volume by selected period.
                </p>
              </div>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 2xl:min-w-[430px]">
            <SegmentedFilter
              label="Period"
              value={filters.trendRange}
              options={RANGE_OPTIONS}
              onChange={(value) => onFilterChange("trendRange", value)}
            />
            <SegmentedFilter
              label="Payment status"
              value={filters.paymentStatus}
              options={STATUS_OPTIONS}
              onChange={(value) => onFilterChange("paymentStatus", value)}
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <MetricPill
            icon={Activity}
            label="Transactions"
            value={totalTransactions.toLocaleString("en-IN")}
            tone="bg-primary/10 text-primary"
          />
          <MetricPill
            icon={IndianRupee}
            label="Revenue"
            value={currencyFormatter.format(totalRevenue)}
            tone="bg-emerald-500/10 text-emerald-600"
          />
          <MetricPill
            icon={RotateCcw}
            label="Refunds"
            value={currencyFormatter.format(totalRefunds)}
            tone="bg-rose-500/10 text-rose-600"
          />
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="h-[340px] rounded-3xl border border-border bg-gradient-to-b from-slate-50 to-white p-3">
          {data.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-white text-center">
              <XCircle className="mb-2 h-8 w-8 text-muted-foreground" />
              <p className="text-sm font-bold text-foreground">No payment data found</p>
              <p className="text-xs text-muted-foreground">Try another range or status filter.</p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 4 }}>
                <defs>
                  <linearGradient id="dashboardRevenue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#003152" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#003152" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="4 4" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke="#64748B"
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  yAxisId="count"
                  stroke="#64748B"
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                />
                <YAxis
                  yAxisId="amount"
                  orientation="right"
                  stroke="#64748B"
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value) => `₹${compactCurrencyFormatter.format(Number(value || 0))}`}
                />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgba(0, 49, 82, 0.05)" }} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 12, paddingTop: 12 }} />
                <Bar
                  yAxisId="count"
                  dataKey="bookings"
                  name="Transactions"
                  fill="#ADDFF1"
                  stroke="#2AA6CF"
                  strokeWidth={1}
                  radius={[10, 10, 0, 0]}
                  maxBarSize={42}
                />
                <Area
                  yAxisId="amount"
                  type="monotone"
                  dataKey="revenue"
                  name="Revenue"
                  stroke="#003152"
                  strokeWidth={3}
                  fill="url(#dashboardRevenue)"
                  dot={{ r: 3, fill: "#003152", strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                />
                <Area
                  yAxisId="amount"
                  type="monotone"
                  dataKey="refundAmount"
                  name="Refund"
                  stroke="#EF4444"
                  strokeWidth={2}
                  fill="transparent"
                  dot={{ r: 3, fill: "#EF4444", strokeWidth: 0 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
        <LegendRow payments={payments} />
      </CardContent>
    </Card>
  )
}
