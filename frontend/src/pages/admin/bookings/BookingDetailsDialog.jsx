import {
  ArrowDown,
  Armchair,
  BusFront,
  CalendarDays,
  Clock3,
  CreditCard,
  IndianRupee,
  Mail,
  MapPin,
  Phone,
  ReceiptText,
  Ticket,
  UserRound,
  UsersRound,
  X,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Link } from "react-router-dom"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { BOOKING_STATUS, PAYMENT_STATUS, PAYMENT_STYLES, STATUS_STYLES } from "./bookingConstants"
import {
  formatCurrency,
  formatDate,
  formatStatusLabel,
  getPassenger,
  getRoute,
  getSeatLabels,
  getTripDate,
  normalizeStatus,
} from "./bookingUtils"

const badgeClass = (styles, value) =>
  cn("h-7 rounded-full px-3 text-[11px] font-semibold capitalize", styles[normalizeStatus(value)])

function SectionTitle({ icon: Icon, title, description }) {
  return (
    <div className="mb-3 flex items-start gap-2.5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="h-4 w-4" />
      </span>
      <div>
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {description && <p className="mt-0.5 text-xs leading-4 text-muted-foreground">{description}</p>}
      </div>
    </div>
  )
}

function InfoItem({ icon: Icon, label, value, className }) {
  return (
    <div className={cn("min-w-0 rounded-xl border border-border/70 bg-background p-3", className)}>
      <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        <Icon className="h-3.5 w-3.5 shrink-0" /> {label}
      </p>
      <p className="mt-1.5 break-words text-sm font-semibold leading-5 text-foreground">{value}</p>
    </div>
  )
}

function ContactRow({ icon: Icon, label, value }) {
  return (
    <div className="flex min-w-0 items-center gap-3 px-3.5 py-3 sm:px-4">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</p>
        <p className="mt-0.5 break-words text-sm font-semibold leading-5 text-foreground">{value}</p>
      </div>
    </div>
  )
}

function PassengerSeats({ seats, fallbackName }) {
  if (!seats.length) return <p className="text-sm text-muted-foreground">No passenger seats assigned.</p>

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {seats.map((seat, index) => {
        const seatNumber = seat?.seatNumber || seat?.number || seat || "—"
        const details = [seat?.passengerAge && `${seat.passengerAge} yrs`, seat?.passengerGender]
          .filter(Boolean)
          .join(" · ")

        return (
          <div key={`${seatNumber}-${index}`} className="flex items-center gap-3 rounded-xl border border-border/70 bg-background p-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-sm font-bold text-primary">
              {seatNumber}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">{seat?.passengerName || fallbackName}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{details || "Passenger details unavailable"}</p>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function BookingDetailsDialog({ booking, open, onOpenChange }) {
  if (!booking) return null

  const passenger = getPassenger(booking)
  const route = getRoute(booking)
  const seats = Array.isArray(booking.seatNumbers) ? booking.seatNumbers : []
  const seatCount = getSeatLabels(booking).length
  const bus = booking.scheduleId?.busId
  const busName = bus?.busName || bus?.busNumber || "Bus not assigned"
  const busNumber = bus?.busNumber && bus?.busName ? bus.busNumber : null
  const bookingStatus = formatStatusLabel(booking.bookingStatus, BOOKING_STATUS.PENDING)
  const paymentStatus = formatStatusLabel(booking.paymentStatus, PAYMENT_STATUS.PENDING)
  const boardingPoint = booking.boardingStop?.name || route.source
  const dropPoint = booking.dropStop?.name || route.destination
  const paymentReference = booking.phonePeTransactionId || booking.phonePeMerchantTransactionId

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[92dvh] w-[calc(100%-1rem)] max-w-4xl flex-col gap-0 overflow-hidden rounded-2xl border-border/80 p-0 shadow-2xl sm:w-[calc(100%-2rem)] sm:rounded-3xl"
      >
        <header className="relative shrink-0 border-b border-border/70 bg-gradient-to-br from-primary/15 via-primary/5 to-background px-4 py-4 sm:px-6 sm:py-5">
          <DialogClose className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full border border-border/70 bg-background/80 text-muted-foreground shadow-sm backdrop-blur transition hover:bg-background hover:text-foreground focus:outline-none focus:ring-2 focus:ring-primary sm:right-5 sm:top-5">
            <X className="h-4 w-4" />
            <span className="sr-only">Close booking details</span>
          </DialogClose>

          <DialogHeader className="pr-11 text-left">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
                <ReceiptText className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <DialogTitle className="text-lg font-semibold tracking-tight sm:text-xl">Booking details</DialogTitle>
                <DialogDescription className="mt-1 text-xs sm:text-sm">
                  Complete reservation and payment information
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <div className="mt-3 text-xs text-muted-foreground">{Number(booking.entitlementVersion) === 2 ? <span>V2 dated reservation · {booking.productLabel || booking.fundingType} · <Link className="font-semibold underline" to="/dashboard/ride-plans/operations">Purchased terms, fees and actual leg</Link></span> : <span>{booking.planType === "MONTHLY" ? "Legacy Monthly · original reusable QR and stored validity" : "Legacy booking · purchased cancellation terms"}</span>}</div>

          <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-primary/15 bg-background/80 p-3.5 backdrop-blur sm:flex-row sm:items-center sm:justify-between sm:p-4">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">PNR number</p>
              <p className="mt-1 break-all font-mono text-xl font-bold tracking-wide text-primary sm:text-2xl">
                {booking.pnrNumber || "Unavailable"}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline" className={badgeClass(STATUS_STYLES, bookingStatus)}>{bookingStatus}</Badge>
              <Badge variant="outline" className={badgeClass(PAYMENT_STYLES, paymentStatus)}>{paymentStatus}</Badge>
            </div>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
          <div className="space-y-5">
            <section>
              <SectionTitle icon={MapPin} title="Journey details" description="Route, schedule and assigned vehicle" />
              <div className="rounded-2xl border border-border/70 bg-muted/25 p-3.5 sm:p-4">
                <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Boarding point</p>
                    <p className="mt-1 break-words text-sm font-semibold leading-5 text-foreground">{boardingPoint}</p>
                  </div>
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-background text-muted-foreground shadow-sm">
                    <ArrowDown className="h-3.5 w-3.5 sm:-rotate-90" />
                  </span>
                  <div className="min-w-0 sm:text-right">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Drop-off point</p>
                    <p className="mt-1 break-words text-sm font-semibold leading-5 text-foreground">{dropPoint}</p>
                  </div>
                </div>
                <div className="mt-3 grid gap-2 border-t border-border/60 pt-3 sm:grid-cols-2">
                  <InfoItem icon={CalendarDays} label="Departure" value={formatDate(getTripDate(booking), true)} />
                  <InfoItem icon={BusFront} label="Bus" value={busNumber ? `${busName} · ${busNumber}` : busName} />
                </div>
              </div>
            </section>

            <div className="grid gap-5 md:grid-cols-2">
              <section>
                <SectionTitle icon={UserRound} title="Primary passenger" description="Contact information for this booking" />
                <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/70 bg-background">
                  <ContactRow icon={UserRound} label="Passenger name" value={passenger.name} />
                  <ContactRow icon={Phone} label="Phone number" value={passenger.phone} />
                  <ContactRow icon={Mail} label="Email address" value={passenger.email} />
                </div>
              </section>

              <section>
                <SectionTitle icon={CreditCard} title="Payment summary" description="Fare and transaction information" />
                <div className="rounded-2xl border border-primary/15 bg-primary/5 p-4">
                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-primary">Total fare</p>
                      <p className="mt-1 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{formatCurrency(booking.totalAmount)}</p>
                    </div>
                    <IndianRupee className="h-7 w-7 text-primary/60" />
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-primary/10 pt-3 text-xs">
                    <div><p className="text-muted-foreground">Amount paid</p><p className="mt-1 font-semibold text-foreground">{formatCurrency(booking.amountPaid)}</p></div>
                    <div><p className="text-muted-foreground">Payment method</p><p className="mt-1 font-semibold text-foreground">{booking.paymentMethod || "Unavailable"}</p></div>
                    {Number(booking.discountAmount) > 0 && <div><p className="text-muted-foreground">Discount</p><p className="mt-1 font-semibold text-emerald-600">-{formatCurrency(booking.discountAmount)}</p></div>}
                    {paymentReference && <div className="min-w-0"><p className="text-muted-foreground">Payment reference</p><p className="mt-1 truncate font-mono font-semibold text-foreground" title={paymentReference}>{paymentReference}</p></div>}
                  </div>
                </div>
              </section>
            </div>

            <section>
              <SectionTitle icon={UsersRound} title={`Passengers & seats (${seatCount})`} description="Traveller information linked to each selected seat" />
              <PassengerSeats seats={seats} fallbackName={passenger.name} />
            </section>

            <section>
              <SectionTitle icon={Ticket} title="Booking information" description="Reservation status and activity details" />
              <div className="overflow-hidden rounded-2xl border border-border/70 bg-background">
                <div className="grid grid-cols-3 divide-x divide-border/70">
                  <div className="min-w-0 p-3.5 sm:p-4">
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"><Armchair className="h-3.5 w-3.5" /> Seats</p>
                    <p className="mt-1.5 text-sm font-semibold text-foreground">{seatCount || "—"}</p>
                  </div>
                  <div className="min-w-0 p-3.5 sm:p-4">
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"><Ticket className="h-3.5 w-3.5" /> Ticket</p>
                    <p className="mt-1.5 break-words text-sm font-semibold text-foreground">{booking.ticketStatus || "Unavailable"}</p>
                  </div>
                  <div className="min-w-0 p-3.5 sm:p-4">
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"><UsersRound className="h-3.5 w-3.5" /> Boarding</p>
                    <p className="mt-1.5 break-words text-sm font-semibold text-foreground">{booking.boardingStatus || "Unavailable"}</p>
                  </div>
                </div>
                <div className="flex flex-col gap-1 border-t border-border/70 bg-muted/20 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
                  <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"><Clock3 className="h-3.5 w-3.5" /> Booked on</p>
                  <p className="text-sm font-semibold text-foreground">{formatDate(booking.createdAt, true)}</p>
                </div>
              </div>
            </section>
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-border/70 bg-muted/20 px-4 py-3 sm:px-6">
          <p className="min-w-0 truncate text-[11px] text-muted-foreground">
            Booking ID: <span className="font-mono">{booking._id || "Unavailable"}</span>
          </p>
          <DialogClose className="shrink-0 rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground shadow-sm transition hover:bg-muted focus:outline-none focus:ring-2 focus:ring-primary">
            Close
          </DialogClose>
        </footer>
      </DialogContent>
    </Dialog>
  )
}
