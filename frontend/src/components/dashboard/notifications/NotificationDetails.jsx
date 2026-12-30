import {
  ArrowLeft,
  CalendarClock,
  CircleUserRound,
  CreditCard,
  ExternalLink,
  Mail,
  MapPin,
  MessageSquareText,
  Phone,
  Ticket,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { NOTIFICATION_TYPE, contactSourceLabel, formatNotificationDate } from "./notificationUtils"

const formatAmount = (value) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number(value) || 0)

const stopName = (stop) => stop?.displayStopName || stop?.name || stop?.stopName || stop?.city || "—"

function DetailRow({ icon: Icon, label, value, mono = false }) {
  return (
    <div className="flex min-w-0 gap-3 border-b border-border/70 py-3 last:border-0">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className={`mt-1 break-words text-sm leading-5 text-foreground ${mono ? "font-mono text-xs" : "font-medium"}`}>
          {value || "—"}
        </p>
      </div>
    </div>
  )
}

export function NotificationDetails({ notification, onBack, onOpenPage }) {
  const isContact = notification.type === NOTIFICATION_TYPE.CONTACT
  const item = notification.data
  const passenger = item.passengerSnapshot || {}
  const payment = item.paymentSnapshot || {}
  const booking = item.bookingSnapshot || {}
  const trip = item.tripSnapshot || {}

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-3 border-b border-border px-4 py-3 sm:px-5">
        <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 rounded-full" onClick={onBack} aria-label="Back to notifications">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">Notification details</p>
          <p className="text-xs text-muted-foreground">{formatNotificationDate(notification.createdAt)}</p>
        </div>
        <Badge variant="outline" className="shrink-0 rounded-full text-[10px]">
          {isContact ? contactSourceLabel(item) : "Payment help"}
        </Badge>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-5">
        <div className="rounded-2xl border border-primary/15 bg-primary/5 p-4">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-primary">Subject</p>
          <h3 className="mt-1.5 break-words text-base font-semibold leading-6 text-foreground">{notification.title}</h3>
        </div>

        <section className="mt-5">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Contact information</h4>
          <div className="mt-2 divide-y divide-border/70 rounded-2xl border border-border bg-background px-3">
            <DetailRow icon={CircleUserRound} label="Name" value={isContact ? item.name : passenger.name} />
            <DetailRow icon={Phone} label="Phone" value={isContact ? item.phone : passenger.phone} />
            <DetailRow icon={Mail} label="Email" value={isContact ? item.email : passenger.email} />
          </div>
        </section>

        {!isContact && (
          <section className="mt-5">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Payment & trip</h4>
            <div className="mt-2 divide-y divide-border/70 rounded-2xl border border-border bg-background px-3">
              <DetailRow icon={CreditCard} label="Payment" value={`${formatAmount(payment.amount)} · ${payment.status || "Status unavailable"}`} />
              <DetailRow icon={Ticket} label="PNR" value={booking.pnrNumber} mono />
              <DetailRow
                icon={CreditCard}
                label="Payment reference"
                value={payment.providerTransactionId || payment.merchantTransactionId || payment.transactionId}
                mono
              />
              <DetailRow icon={MapPin} label="Route" value={trip.routeName || `${stopName(trip.source)} → ${stopName(trip.destination)}`} />
            </div>
          </section>
        )}

        <section className="mt-5">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Message</h4>
          <div className="mt-2 rounded-2xl border border-border bg-muted/25 p-4">
            <div className="mb-3 flex items-center gap-2 text-muted-foreground">
              <MessageSquareText className="h-4 w-4" />
              <span className="text-xs">Message received</span>
            </div>
            <p className="whitespace-pre-wrap break-words text-sm leading-6 text-foreground">{notification.message}</p>
          </div>
        </section>

        <div className="mt-5 flex items-center gap-2 text-xs text-muted-foreground">
          <CalendarClock className="h-4 w-4" />
          Submitted {formatNotificationDate(notification.createdAt)}
        </div>
      </div>

      <div className="shrink-0 border-t border-border bg-background p-4 sm:px-5">
        <Button className="w-full" onClick={onOpenPage}>
          Open management page <ExternalLink className="h-4 w-4" />
        </Button>
      </div>
    </div>
  )
}
