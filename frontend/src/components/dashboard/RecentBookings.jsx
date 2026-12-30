import { useEffect, useMemo, useState } from "react"
import { ArrowRight, CalendarClock, IndianRupee, Phone, Ticket, UserRound } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { adminApi } from "@/lib/api"

const statusStyles = {
  confirmed: "border-emerald-200 bg-emerald-50 text-emerald-700",
  boarded: "border-blue-200 bg-blue-50 text-blue-700",
  pending: "border-amber-200 bg-amber-50 text-amber-700",
  cancelled: "border-rose-200 bg-rose-50 text-rose-700",
  completed: "border-primary/20 bg-primary/10 text-primary",
  failed: "border-rose-200 bg-rose-50 text-rose-700",
}

const paymentStyles = {
  completed: "text-emerald-700",
  pending: "text-amber-700",
  failed: "text-rose-700",
  refunded: "text-blue-700",
}

const currencyFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
})

function getPointName(point) {
  if (!point) return ""
  if (typeof point === "string") return point
  return point.displayStopName || point.stopName || point.name || point.label || ""
}

function getRouteLabel(booking) {
  const route = booking?.scheduleId?.routeId || {}
  const source = getPointName(route.source)
  const destination = getPointName(route.destination)
  if (source && destination) return { source, destination }

  const boarding = getPointName(booking?.boardingStop)
  const drop = getPointName(booking?.dropStop)
  return {
    source: source || boarding || "Boarding point",
    destination: destination || drop || "Drop-off point",
  }
}

function getSeatSummary(booking) {
  const seats = Array.isArray(booking?.seatNumbers) ? booking.seatNumbers : []
  const seatLabels = seats
    .map((seat) => seat?.seatNumber || seat?.number || seat)
    .filter(Boolean)
    .map(String)

  if (!seatLabels.length) return "No seats"
  if (seatLabels.length <= 3) return seatLabels.join(", ")
  return `${seatLabels.slice(0, 3).join(", ")} +${seatLabels.length - 3}`
}

function formatDate(value) {
  if (!value) return "-"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "-"
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })
}

function BookingSkeleton() {
  return (
    <div className="space-y-3">
      {[0, 1, 2].map((item) => (
        <div key={item} className="rounded-2xl border border-border bg-white p-4">
          <div className="h-4 w-36 animate-pulse rounded bg-slate-200" />
          <div className="mt-3 h-3 w-full animate-pulse rounded bg-slate-100" />
          <div className="mt-2 h-3 w-2/3 animate-pulse rounded bg-slate-100" />
        </div>
      ))}
    </div>
  )
}

function BookingCard({ booking }) {
  const route = getRouteLabel(booking)
  const customer = booking.customerId || {}
  const passengerName = customer.name || booking.passengerName || "Passenger"
  const pnr = booking.pnrNumber || booking.pnr || "-"
  const bookingStatus = String(booking.bookingStatus || "Pending")
  const paymentStatus = String(booking.paymentStatus || "Pending")
  const statusKey = bookingStatus.toLowerCase()
  const paymentKey = paymentStatus.toLowerCase()
  const tripDate = booking.scheduleId?.departureDate || booking.journeyDate || booking.createdAt
  const bus = booking.scheduleId?.busId
  const busLabel = bus?.busNumber || bus?.busName || "Bus not assigned"

  return (
    <article className="rounded-3xl border border-border bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <UserRound className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-black text-foreground">{passengerName}</h3>
              <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Phone className="h-3 w-3" />
                <span>{customer.phone || "Phone unavailable"}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="shrink-0 text-right">
          <p className="text-base font-black text-foreground">
            {currencyFormatter.format(Number(booking.totalAmount || 0))}
          </p>
          <p className={cn("text-[11px] font-bold", paymentStyles[paymentKey] || "text-muted-foreground")}>
            {paymentStatus}
          </p>
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-slate-100 bg-slate-50 p-3">
        <div className="flex items-center gap-2 text-sm font-black text-foreground">
          <span className="min-w-0 truncate">{route.source}</span>
          <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate">{route.destination}</span>
        </div>
        <div className="mt-2 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
          <div className="flex items-center gap-1.5">
            <CalendarClock className="h-3.5 w-3.5" />
            <span>{formatDate(tripDate)}</span>
          </div>
          <div className="truncate font-semibold">{busLabel}</div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="border-primary/15 bg-primary/5 text-primary">
            <Ticket className="mr-1 h-3 w-3" />
            PNR {pnr}
          </Badge>
          <Badge variant="outline" className="border-slate-200 bg-white text-slate-600">
            Seats {getSeatSummary(booking)}
          </Badge>
        </div>
        <Badge
          variant="outline"
          className={cn("capitalize", statusStyles[statusKey] || "border-slate-200 bg-slate-50 text-slate-600")}
        >
          {bookingStatus}
        </Badge>
      </div>
    </article>
  )
}

export function RecentBookings() {
  const [bookings, setBookings] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => {
    let cancelled = false

    const fetchRecentBookings = async () => {
      try {
        setLoading(true)
        setError("")
        const response = await adminApi.getAllBookings()
        if (!cancelled && response.success) {
          setBookings((Array.isArray(response.data) ? response.data : []).slice(0, 5))
        }
      } catch (err) {
        if (!cancelled) setError(err.message || "Failed to load recent bookings")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    fetchRecentBookings()

    return () => {
      cancelled = true
    }
  }, [])

  const summary = useMemo(() => {
    const total = bookings.length
    const confirmed = bookings.filter((booking) =>
      ["confirmed", "boarded"].includes(String(booking.bookingStatus || "").toLowerCase()),
    ).length
    return { total, confirmed }
  }, [bookings])

  return (
    <Card className="border-border bg-card shadow-sm">
      <CardHeader className="space-y-1">
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle className="text-xl font-black text-foreground">Recent Bookings</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Latest passenger bookings with trip and payment context.
            </p>
          </div>
          <div className="rounded-2xl bg-primary/10 px-3 py-2 text-right">
            <p className="text-[10px] font-black uppercase tracking-wide text-primary">Latest</p>
            <p className="text-sm font-black text-foreground">
              {summary.confirmed}/{summary.total}
            </p>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        {loading ? (
          <BookingSkeleton />
        ) : error ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-700">
            {error}
          </div>
        ) : bookings.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-slate-50 py-10 text-center">
            <IndianRupee className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
            <p className="text-sm font-bold text-foreground">No recent bookings found</p>
            <p className="text-xs text-muted-foreground">New passenger bookings will appear here.</p>
          </div>
        ) : (
          <div className="max-h-[620px] space-y-3 overflow-y-auto pr-1">
            {bookings.map((booking) => (
              <BookingCard key={booking._id} booking={booking} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
