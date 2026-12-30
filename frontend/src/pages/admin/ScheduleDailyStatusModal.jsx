import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { ScheduleDailyTripEditor } from "./schedules/ScheduleDailyTripEditor"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { cn } from "@/lib/utils"

const instanceStatusStyles = {
  SCHEDULED: "bg-primary/10 text-primary border-primary/20",
  ONGOING: "bg-chart-4/10 text-chart-4 border-chart-4/20",
  COMPLETED: "bg-seat-seater/10 text-seat-seater border-seat-seater/20",
  CANCELLED: "bg-destructive/10 text-destructive border-destructive/20",
}

const dutyStatusStyles = {
  PENDING: "bg-slate-100 text-slate-700 border-slate-300",
  ALERT_1: "bg-amber-100 text-amber-700 border-amber-300",
  ALERT_2: "bg-orange-100 text-orange-700 border-orange-300",
  ALERT_3: "bg-red-100 text-red-800 border-red-400",
  ESCALATED: "bg-red-200 text-red-900 border-red-500",
  ACCEPTED: "bg-emerald-100 text-emerald-700 border-emerald-300",
  CANCELLED_BY_SYSTEM: "bg-rose-100 text-rose-700 border-rose-300",
  COMPLETED: "bg-blue-100 text-blue-700 border-blue-300",
}

export function ScheduleDailyStatusModal({
  open,
  onOpenChange,
  schedule,
  instancesLoading,
  instances,
  routes,
  buses,
  drivers,
  selectedRecurringDay,
  onRecurringDayChange,
  recurringDayOptions,
  instanceDraft,
  onDraftFieldChange,
  onSaveDraft,
  isSavingDraft,
  instanceStatusUpdating,
  onInstanceStatusChange,
  onInstanceDutyStatusChange,
  legOptions,
  onLegChange,
}) {
  const routeSource = schedule?.routeId?.source?.name || schedule?.routeId?.source || "-"
  const routeDestination = schedule?.routeId?.destination?.name || schedule?.routeId?.destination || "-"

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] sm:w-[92vw] lg:w-[80vw] lg:max-w-none max-h-[92vh] overflow-hidden p-0">
        <div className="border-b border-border px-4 py-3 sm:px-5">
          <DialogHeader className="space-y-1">
            <DialogTitle className="text-base leading-snug sm:text-lg">
              Daily Status
            </DialogTitle>
            <p className="wrap-break-word text-xs leading-relaxed text-muted-foreground sm:text-sm">
              {routeSource} to {routeDestination}
            </p>
          </DialogHeader>
        </div>

        <div className="max-h-[calc(92vh-92px)] overflow-y-auto px-4 py-3 sm:px-5 sm:py-4">
          <div className="space-y-3 sm:space-y-4">
            {legOptions?.length > 1 ? (
              <div className="max-w-sm space-y-1.5">
                <Label>Journey direction</Label>
                <Select value={String(schedule?._id || "")} onValueChange={onLegChange}>
                  <SelectTrigger><SelectValue placeholder="Select direction" /></SelectTrigger>
                  <SelectContent>{legOptions.map((leg) => (
                    <SelectItem key={leg.schedule._id} value={String(leg.schedule._id)}>{leg.label}</SelectItem>
                  ))}</SelectContent>
                </Select>
              </div>
            ) : null}
            <p className="text-sm font-semibold text-foreground">Daily Journey Instances</p>
          {schedule?.isRecurring ? (
            <ScheduleDailyTripEditor {...{ schedule, routes, buses, drivers, selectedRecurringDay, onRecurringDayChange, recurringDayOptions, instanceDraft, onDraftFieldChange, onSaveDraft, isSavingDraft, instancesLoading }} />
          ) : null}

          {instancesLoading ? (
            <p className="text-sm text-muted-foreground">Loading daily statuses...</p>
          ) : instances.length === 0 ? (
            <p className="text-sm text-muted-foreground">No generated instances found.</p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-border bg-background">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="min-w-[120px]">Date</TableHead>
                    <TableHead className="min-w-[110px]">Departure</TableHead>
                    <TableHead className="min-w-[110px]">Arrival</TableHead>
                    <TableHead className="min-w-[160px]">Status</TableHead>
                    <TableHead className="min-w-[190px]">Duty Status</TableHead>
                    <TableHead className="min-w-[150px]">Duty Report</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {instances.map((instance) => (
                    <TableRow key={instance._id}>
                      <TableCell className="whitespace-nowrap">{new Date(instance.date).toLocaleDateString()}</TableCell>
                      <TableCell>
                        {new Date(instance.plannedDepartureTime).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {new Date(instance.plannedArrivalTime).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </TableCell>
                      <TableCell>
                        <Select
                          value={String(instance.status || "SCHEDULED").toUpperCase()}
                          onValueChange={(value) => onInstanceStatusChange(instance._id, value)}
                          disabled={Boolean(instanceStatusUpdating[`${schedule?._id}:${instance._id}`])}
                        >
                          <SelectTrigger
                            className={cn(
                              "h-8 w-36 border px-2 text-xs font-semibold uppercase tracking-[0.04em]",
                              instanceStatusStyles[String(instance.status || "").toUpperCase()] ||
                                "bg-muted text-foreground border-border",
                            )}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="SCHEDULED">Scheduled</SelectItem>
                            <SelectItem value="ONGOING">In Transit</SelectItem>
                            <SelectItem value="COMPLETED">Completed</SelectItem>
                            <SelectItem value="CANCELLED">Cancelled</SelectItem>
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell>
                        {/* Setting ACCEPTED ahead of time skips duty alerts for that day;
                            the driver can start the trip without accepting. */}
                        <Select
                          value={String(instance.dutyStatus || "PENDING").toUpperCase()}
                          onValueChange={(value) => onInstanceDutyStatusChange(instance._id, value)}
                          disabled={Boolean(instanceStatusUpdating[`${schedule?._id}:${instance._id}:duty`])}
                        >
                          <SelectTrigger
                            className={cn(
                              "h-8 w-44 border px-2 text-[10px] font-bold uppercase tracking-[0.04em]",
                              dutyStatusStyles[
                                String(instance.dutyStatus || "").toUpperCase()
                              ] || dutyStatusStyles.PENDING,
                            )}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.keys(dutyStatusStyles).map((status) => (
                              <SelectItem key={status} value={status}>
                                <span className="text-xs font-semibold uppercase">
                                  {status.split("_").join(" ")}
                                </span>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell>
                        <div className="space-y-0.5 text-xs text-muted-foreground">
                          <p>Attempt: {Number(instance.attemptCount) || 0}</p>
                          <p className="whitespace-nowrap">
                            Last Alert:{" "}
                            {instance.lastAlertSentAt
                              ? new Date(instance.lastAlertSentAt).toLocaleString()
                              : "-"}
                          </p>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
