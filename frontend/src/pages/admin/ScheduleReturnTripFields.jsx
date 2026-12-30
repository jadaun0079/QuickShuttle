import { ArrowLeftRight, Bus, CalendarDays, Clock3, UserRound } from "lucide-react";
import { Input } from "@/components/ui/input";
import { RideServiceFields } from "./schedules/RideServiceFields";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { updateScheduleTiming } from "./schedules/scheduleTiming";

const pointLabel = (point) =>
  String(point?.displayStopName || point?.name || point || "").trim();

export function ScheduleReturnTripFields({
  enabled,
  onEnabledChange,
  value,
  onChange,
  outboundRoute,
  drivers,
  buses,
  outboundBusId,
}) {
  const update = (field, fieldValue) =>
    onChange(updateScheduleTiming(value, field, fieldValue, outboundRoute));
  const reverseRouteLabel = outboundRoute
    ? `${pointLabel(outboundRoute.destination)} → ${pointLabel(outboundRoute.source)}`
    : "Select the outbound route first";
  const stopCount = Array.isArray(outboundRoute?.stops)
    ? outboundRoute.stops.length
    : 0;

  return (
    <div className="rounded-xl border border-border bg-muted/20 p-3 sm:p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex gap-2.5">
          <div className="rounded-lg bg-primary/10 p-2 text-primary">
            <ArrowLeftRight className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-semibold">Return service</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Assign the return bus, driver and timings independently.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onEnabledChange(!enabled)}
          className={cn(
            "relative mt-1 inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors",
            enabled ? "bg-primary" : "bg-muted-foreground/30",
          )}
          role="switch"
          aria-checked={enabled}
        >
          <span
            className={cn(
              "pointer-events-none h-5 w-5 rounded-full bg-background shadow-sm transition-transform",
              enabled ? "translate-x-5" : "translate-x-0",
            )}
          />
        </button>
      </div>

      {enabled && (
        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label className="flex items-center gap-1.5 text-xs font-medium">
              <ArrowLeftRight className="h-3.5 w-3.5" /> Automatic reverse route
            </Label>
            <div className="rounded-lg border border-border bg-background px-3 py-2">
              <p className="text-sm font-semibold text-foreground">{reverseRouteLabel}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {stopCount > 0
                  ? `All ${stopCount} stops are covered from last to first in reverse order.`
                  : "The backend creates the exact reverse path automatically."}
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-xs font-medium">
              <Bus className="h-3.5 w-3.5" /> Return bus
            </Label>
            <Select value={value.busId || outboundBusId || ""} onValueChange={(next) => update("busId", next)}>
              <SelectTrigger className="h-9 w-full text-sm">
                <SelectValue placeholder="Select return bus" />
              </SelectTrigger>
              <SelectContent>
                {buses.map((bus) => (
                  <SelectItem key={bus._id} value={bus._id}>
                    {bus.busName} ({bus.busNumber})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-xs font-medium">
              <UserRound className="h-3.5 w-3.5" /> Return driver
            </Label>
            <Select value={value.driverId} onValueChange={(next) => update("driverId", next)}>
              <SelectTrigger className="h-9 w-full text-sm">
                <SelectValue placeholder="Select return driver" />
              </SelectTrigger>
              <SelectContent>
                {drivers.map((driver) => (
                  <SelectItem key={driver._id} value={driver._id}>
                    {driver.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-xs font-medium">
              <CalendarDays className="h-3.5 w-3.5" /> Return departure date
            </Label>
            <Input
              type="date"
              className="h-9 text-sm"
              value={value.departureDate}
              onChange={(event) => update("departureDate", event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-xs font-medium">
              <Clock3 className="h-3.5 w-3.5" /> Return departure time
            </Label>
            <Input
              type="time"
              className="h-9 text-sm"
              value={value.departureTime}
              onChange={(event) => update("departureTime", event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-xs font-medium">
              <CalendarDays className="h-3.5 w-3.5" /> Return arrival date
            </Label>
            <Input
              type="date"
              className="h-9 text-sm"
              value={value.arrivalDate}
              onChange={(event) => update("arrivalDate", event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-xs font-medium">
              <Clock3 className="h-3.5 w-3.5" /> Return arrival time
            </Label>
            <Input
              type="time"
              className="h-9 text-sm"
              value={value.arrivalTime}
              onChange={(event) => update("arrivalTime", event.target.value)}
            />
          </div>
        </div>
      )}
      {enabled && <RideServiceFields value={value.ridePlanService} onChange={(ridePlanService) => onChange((current) => ({ ...current, ridePlanService }))} />}
    </div>
  );
}
