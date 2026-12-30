import { ArrowRight, CalendarDays, Eye, IndianRupee, MapPin, Ticket, UserRound } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { cn } from "@/lib/utils"
import {
  BOOKING_STATUS,
  PAYMENT_STATUS,
  PAYMENT_STYLES,
  STATUS_STYLES,
} from "./bookingConstants"
import {
  formatCurrency,
  formatDate,
  formatStatusLabel,
  getBookingDate,
  getPassenger,
  getRoute,
  getSeatLabels,
  getSeatSummary,
  normalizeStatus,
} from "./bookingUtils"

const badgeClass = (styles, value) =>
  cn("rounded-full px-2.5 py-1 text-[10px] font-bold capitalize", styles[normalizeStatus(value)])

function LoadingRows() {
  return (
    <>
      <div className="space-y-3 lg:hidden">
        {[0, 1, 2].map((item) => (
          <div key={item} className="animate-pulse rounded-2xl border border-border bg-card p-4">
            <div className="h-4 w-28 rounded bg-muted" />
            <div className="mt-4 h-14 rounded-xl bg-muted/70" />
            <div className="mt-3 h-8 rounded bg-muted/50" />
          </div>
        ))}
      </div>
      <div className="hidden animate-pulse space-y-2 lg:block">
        {[0, 1, 2, 3, 4].map((item) => (
          <div key={item} className="grid grid-cols-8 gap-4 rounded-xl bg-muted/30 p-4">
            {Array.from({ length: 8 }, (_, index) => <div key={index} className="h-5 rounded bg-muted" />)}
          </div>
        ))}
      </div>
    </>
  )
}

function EmptyState({ filtered }) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-muted/20 px-5 py-12 text-center">
      <Ticket className="mx-auto h-9 w-9 text-muted-foreground/60" />
      <h3 className="mt-3 text-sm font-bold text-foreground">
        {filtered ? "No matching bookings" : "No bookings yet"}
      </h3>
      <p className="mt-1 text-xs text-muted-foreground">
        {filtered ? "Try changing the search or filters." : "New reservations will appear here."}
      </p>
    </div>
  )
}

function MobileBookingCard({ booking, onView }) {
  const passenger = getPassenger(booking)
  const route = getRoute(booking)
  const bookingDate = getBookingDate(booking)
  const bookingStatus = formatStatusLabel(booking.bookingStatus, BOOKING_STATUS.PENDING)
  const paymentStatus = formatStatusLabel(booking.paymentStatus, PAYMENT_STATUS.PENDING)

  return (
    <article className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition-shadow hover:shadow-md">
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-black tracking-wide text-primary">
                {booking.pnrNumber || "PNR unavailable"}
              </span>
              <Badge variant="outline" className={badgeClass(STATUS_STYLES, bookingStatus)}>
                {bookingStatus}
              </Badge>
            </div>
            <h3 className="mt-2 truncate text-base font-black text-foreground">{passenger.name}</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">{passenger.phone}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-9 w-9 shrink-0 rounded-xl border-primary/15 bg-primary/5 text-primary"
            onClick={() => onView(booking)}
            aria-label={`View booking ${booking.pnrNumber || "details"}`}
          >
            <Eye className="h-4 w-4" />
          </Button>
        </div>

        <div className="mt-4 rounded-xl border border-border/70 bg-muted/30 p-3">
          <div className="flex min-w-0 items-center gap-2 text-sm font-bold text-foreground">
            <MapPin className="h-4 w-4 shrink-0 text-primary" />
            <span className="min-w-0 truncate">{route.source}</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 truncate">{route.destination}</span>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-muted/30 p-3">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5" /> Journey
            </p>
            <p className="mt-1.5 text-xs font-bold text-foreground">{formatDate(bookingDate)}</p>
          </div>
          <div className="rounded-xl bg-muted/30 p-3">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
              <IndianRupee className="h-3.5 w-3.5" /> Fare
            </p>
            <p className="mt-1.5 text-sm font-black text-foreground">{formatCurrency(booking.totalAmount)}</p>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/20 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <UserRound className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Seats: {getSeatSummary(booking)}</span>
        </div>
        <Badge variant="outline" className={badgeClass(PAYMENT_STYLES, paymentStatus)}>
          {paymentStatus}
        </Badge>
      </div>
    </article>
  )
}

export function BookingList({ bookings, loading, hasFilters, onView }) {
  if (loading) return <LoadingRows />
  if (!bookings.length) return <EmptyState filtered={hasFilters} />

  return (
    <>
      <div className="space-y-3 lg:hidden">
        {bookings.map((booking) => (
          <MobileBookingCard key={booking._id || booking.pnrNumber} booking={booking} onView={onView} />
        ))}
      </div>

      <div className="hidden overflow-x-auto lg:block">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/30 hover:bg-muted/30">
              <TableHead>PNR / Passenger</TableHead><TableHead>Route</TableHead>
              <TableHead>Journey</TableHead><TableHead>Seats</TableHead>
              <TableHead>Fare</TableHead><TableHead>Status</TableHead>
              <TableHead>Payment</TableHead><TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {bookings.map((booking) => {
              const passenger = getPassenger(booking)
              const route = getRoute(booking)
              const bookingStatus = formatStatusLabel(booking.bookingStatus, BOOKING_STATUS.PENDING)
              const paymentStatus = formatStatusLabel(booking.paymentStatus, PAYMENT_STATUS.PENDING)
              return (
                <TableRow key={booking._id || booking.pnrNumber} className="hover:bg-muted/20">
                  <TableCell><p className="font-mono text-xs font-black text-primary">{booking.pnrNumber}</p><p className="mt-1 text-sm font-bold">{passenger.name}</p><p className="text-xs text-muted-foreground">{passenger.phone}</p></TableCell>
                  <TableCell><div className="flex max-w-64 items-center gap-2 text-xs font-semibold"><span className="truncate">{route.source}</span><ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /><span className="truncate">{route.destination}</span></div></TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{formatDate(getBookingDate(booking))}</TableCell>
                  <TableCell><div className="flex max-w-40 flex-wrap gap-1">{getSeatLabels(booking).map((seat) => <Badge key={seat} variant="outline" className="h-5 px-1.5 text-[10px]">{seat}</Badge>)}</div></TableCell>
                  <TableCell className="whitespace-nowrap font-black">{formatCurrency(booking.totalAmount)}</TableCell>
                  <TableCell><Badge variant="outline" className={badgeClass(STATUS_STYLES, bookingStatus)}>{bookingStatus}</Badge></TableCell>
                  <TableCell><Badge variant="outline" className={badgeClass(PAYMENT_STYLES, paymentStatus)}>{paymentStatus}</Badge></TableCell>
                  <TableCell className="text-right"><Button variant="ghost" size="icon" className="h-9 w-9 rounded-xl" onClick={() => onView(booking)} aria-label={`View booking ${booking.pnrNumber}`}><Eye className="h-4 w-4" /></Button></TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </>
  )
}
