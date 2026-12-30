import { useCallback, useEffect, useState } from "react"
import { toast } from "react-hot-toast"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  SUPPORT_REQUEST_STATUS,
  SUPPORT_REQUEST_STATUS_LABELS,
} from "@/constants/support"
import { adminApi } from "@/lib/api"
import { cn } from "@/lib/utils"

const formatDate = (value) => {
  if (!value) return "-"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "-"
  return date.toLocaleString("en-IN")
}

const formatAmount = (value) => `Rs. ${Number(value || 0).toLocaleString("en-IN")}`

const stopName = (stop) =>
  stop?.displayStopName || stop?.name || stop?.stopName || stop?.city || "-"

/** Label + full-width value; breakAll for email / IDs so nothing hides off-screen */
function DetailRow({ label, value, breakAll = false, mono = false }) {
  const text = value === undefined || value === null || value === "" ? "—" : String(value)
  return (
    <div className="border-b border-border py-3 last:border-b-0 sm:grid sm:grid-cols-[140px_minmax(0,1fr)] sm:items-start sm:gap-6">
      <dt className="mb-1 text-xs font-medium text-muted-foreground sm:mb-0 sm:pt-0.5">
        {label}
      </dt>
      <dd
        className={cn(
          "min-w-0 text-sm leading-snug text-foreground",
          breakAll && "break-all",
          mono && "font-mono text-[13px]",
        )}
      >
        {text}
      </dd>
    </div>
  )
}

function InfoSection({ title, children }) {
  return (
    <section className="min-w-0 rounded-md border border-border bg-card">
      <h3 className="border-b border-border bg-muted/40 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      <dl className="min-w-0 px-4">{children}</dl>
    </section>
  )
}

export function SupportRequestDetailsDialog({ request, onClose, onRequestUpdated }) {
  const [saving, setSaving] = useState(false)

  const handleOpenChange = useCallback(
    (open) => {
      if (!open) onClose?.()
    },
    [onClose],
  )

  const handleStatusChange = async (nextStatus) => {
    if (!request?._id || nextStatus === request.status) return
    try {
      setSaving(true)
      const res = await adminApi.updateSupportRequestStatus(request._id, {
        status: nextStatus,
      })
      if (!res?.success) {
        throw new Error(res?.message || "Could not update status")
      }
      toast.success("Status updated")
      onRequestUpdated?.(res.data)
    } catch (err) {
      toast.error(err?.message || "Update failed")
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    if (!request) setSaving(false)
  }, [request])

  return (
    <Dialog open={Boolean(request)} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton
        className={cn(
          /* Override dialog default sm:max-w-lg so the shell can actually grow wide */
          "flex max-h-[92vh] flex-col gap-0 overflow-hidden p-0",
          "w-[calc(100vw-1rem)] max-w-[calc(100vw-1rem)]",
          "sm:max-w-7xl md:max-w-[88rem] lg:max-w-[min(96rem,calc(100vw-3rem))]",
        )}
      >
        <div className="min-w-0 shrink-0 border-b border-border px-5 py-4 sm:px-8">
          <DialogHeader className="space-y-4 text-left">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between lg:gap-8">
              <div className="min-w-0 flex-1 space-y-1 pr-8">
                <DialogTitle className="text-lg font-semibold leading-tight text-foreground">
                  Support request
                </DialogTitle>
                <DialogDescription className="text-sm text-muted-foreground">
                  Passenger message and booking snapshots for this ticket.
                </DialogDescription>
              </div>
              {request ? (
                <div className="flex w-full shrink-0 flex-col gap-1.5 sm:max-w-[240px]">
                  <Label htmlFor="dialog-support-status" className="text-xs text-muted-foreground">
                    Status
                  </Label>
                  <Select
                    value={request.status}
                    disabled={saving}
                    onValueChange={handleStatusChange}
                  >
                    <SelectTrigger id="dialog-support-status" className="h-10 w-full bg-background">
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.values(SUPPORT_REQUEST_STATUS).map((s) => (
                        <SelectItem key={s} value={s}>
                          {SUPPORT_REQUEST_STATUS_LABELS[s]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
            </div>
          </DialogHeader>
        </div>

        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-5 py-6 sm:px-8">
          {request ? (
            <div className="mx-auto max-w-full space-y-6">
              <InfoSection title="Passenger">
                <DetailRow label="Name" value={request.passengerSnapshot?.name} />
                <DetailRow label="Phone" value={request.passengerSnapshot?.phone} breakAll />
                <DetailRow label="Email" value={request.passengerSnapshot?.email} breakAll />
              </InfoSection>

              <Separator className="my-2" />

              <InfoSection title="Payment & booking">
                <DetailRow
                  label="Ledger Transaction ID"
                  value={request.paymentSnapshot?.transactionId}
                  breakAll
                  mono
                />
                <DetailRow
                  label="PhonePe Transaction ID"
                  value={request.paymentSnapshot?.providerTransactionId}
                  breakAll
                  mono
                />
                <DetailRow
                  label="Merchant Transaction ID"
                  value={request.paymentSnapshot?.merchantTransactionId}
                  breakAll
                  mono
                />
                <DetailRow label="Amount" value={formatAmount(request.paymentSnapshot?.amount)} />
                <DetailRow label="PNR" value={request.bookingSnapshot?.pnrNumber} breakAll />
                <DetailRow label="Subject" value={request.subject} />
              </InfoSection>

              <Separator className="my-2" />

              <InfoSection title="Trip & driver">
                <DetailRow label="Route" value={request.tripSnapshot?.routeName} />
                <DetailRow
                  label="Trip"
                  value={`${stopName(request.tripSnapshot?.source)} → ${stopName(
                    request.tripSnapshot?.destination,
                  )}`}
                />
                <DetailRow label="Driver" value={request.tripSnapshot?.driver?.name} />
                <DetailRow label="Bus" value={request.tripSnapshot?.bus?.busNumber} />
                <DetailRow
                  label="Departure"
                  value={formatDate(request.tripSnapshot?.plannedDepartureTime)}
                />
                <DetailRow label="Submitted" value={formatDate(request.createdAt)} />
              </InfoSection>

              <Separator className="my-2" />

              <section className="min-w-0 rounded-md border border-border bg-card">
                <h3 className="border-b border-border bg-muted/40 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Message
                </h3>
                <div className="min-w-0 px-4 py-4">
                  <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">
                    {request.message}
                  </p>
                </div>
              </section>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
