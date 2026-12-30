import { ArrowRight, BusFront, CalendarDays, Clock3, Repeat2, UserRound, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { ScheduleActions } from "./ScheduleActions";
import { ScheduleDutyFields } from "./ScheduleDutyFields";
import { RideEligibilityToggle } from "../ridePlans/RideEligibilityToggle";

const dateLabel = (value) => new Date(value).toLocaleDateString([], { day: "2-digit", month: "short", year: "numeric" });
const clockLabel = (value) => new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function TripTimes({ trip, title }) {
  const departure = trip.plannedDepartureTime || trip.departureDate;
  const arrival = trip.plannedArrivalTime || trip.arrivalDate;
  return (
    <div className="min-w-0">
      <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground"><Clock3 className="size-3" />{title}</p>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1"><p className="text-base font-bold tabular-nums text-foreground">{clockLabel(departure)}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{dateLabel(departure)}</p></div>
        <ArrowRight className="size-4 shrink-0 text-muted-foreground/60" />
        <div className="min-w-0 flex-1"><p className="text-base font-bold tabular-nums text-foreground">{clockLabel(arrival)}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{dateLabel(arrival)}</p></div>
      </div>
    </div>
  );
}

export function ScheduleCard({ schedule, model }) {
  const { getDisplayStatus, getEffectiveDutyInfoForSchedule, getScheduleSeatSummary, getScheduleRouteName,
    getInstancePoolForTripStatus, selectedInstanceIdBySchedule, todayServiceDateKey } = model;
  const status = getDisplayStatus(schedule);
  const dutyInfo = getEffectiveDutyInfoForSchedule(schedule);
  const seats = getScheduleSeatSummary(schedule);
  const selected = getInstancePoolForTripStatus(schedule).find((instance) => String(instance._id) === String(selectedInstanceIdBySchedule[schedule._id]));
  const trip = selected || schedule.currentDayInstance || schedule;
  const hasReturn = schedule.tripType === "ROUND_TRIP" && schedule.pairedScheduleId;
  const enabled = schedule.isEnabled !== false;
  return (
    <article className={cn("min-w-0 overflow-hidden rounded-2xl border bg-card shadow-sm transition-shadow hover:shadow-md", enabled ? "border-border/70" : "border-dashed border-border bg-muted/20")}>
      <div className="flex flex-col gap-3 border-b border-border/60 px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-5">
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="rounded-md text-[10px] font-semibold">{hasReturn ? "Two-sided" : "One-sided"}</Badge>
            {schedule.isRecurring ? <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground"><Repeat2 className="size-3" />Recurring</span> : null}
            {!enabled ? <Badge variant="secondary" className="rounded-md text-[10px]">Trip Off</Badge> : null}
          </div>
          <h2 className="break-words text-base font-bold leading-snug text-foreground sm:text-lg">{getScheduleRouteName(schedule)}</h2>
          <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground"><CalendarDays className="size-3" />{dateLabel(schedule.departureDate)}{schedule.isRecurring ? " · Series start" : ""}</p>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-1.5 sm:items-end">
          <Badge variant="outline" className={cn("rounded-lg px-2.5 py-1 text-[11px] font-semibold", status.className)}>{status.label}</Badge>
          <RideEligibilityToggle record={schedule} kind="schedule" canEdit={model.ridePlanCanEdit} onSaved={model.applyRideEligibility} />
          {schedule.isRecurring ? <span className="text-[10px] text-muted-foreground">Today · {todayServiceDateKey}</span> : null}
        </div>
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-5 px-4 py-5 sm:grid-cols-2 sm:px-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,.8fr)]">
        <div className="min-w-0 space-y-2">
          <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground"><BusFront className="size-3" />Bus & Driver</p>
          <p className="break-words text-sm font-semibold text-foreground">{schedule.busId?.busName || "NA"}</p>
          <p className="text-xs font-medium text-muted-foreground">{schedule.busId?.busNumber || "NA"}</p>
          <p className="flex items-start gap-1.5 text-xs text-foreground"><UserRound className="mt-0.5 size-3 shrink-0" />{schedule.driverId?.name || "NA"}</p>
          {schedule.driverId ? <span className={cn("inline-flex items-center gap-1.5 text-[10px] font-semibold", schedule.driverId.isOnline ? "text-emerald-600" : "text-muted-foreground")}>
            <span className={cn("size-1.5 rounded-full", schedule.driverId.isOnline ? "bg-emerald-500" : "bg-muted-foreground/50")} />{schedule.driverId.isOnline ? "Online" : "Offline"}
          </span> : null}
        </div>
        <TripTimes trip={trip} title="Departure & arrival" />
        <div className="min-w-0">{hasReturn ? <>
          <TripTimes trip={schedule.pairedScheduleId} title="Return journey" />
          <RideEligibilityToggle record={schedule.pairedScheduleId} kind="schedule" label="Return Ride Packs" canEdit={model.ridePlanCanEdit} onSaved={model.applyRideEligibility} />
          <p className="mt-2 break-words text-[11px] text-muted-foreground">{getScheduleRouteName(schedule.pairedScheduleId)}</p>
        </> : <p className="text-[11px] text-muted-foreground">One-sided service</p>}
          {schedule.isRecurring ? <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-5 text-muted-foreground"><Repeat2 className="mt-1 size-3 shrink-0" />{schedule.recurringDays?.join(", ")}</p> : null}
        </div>
        <div className="min-w-0 rounded-xl border border-border/60 bg-muted/30 p-3" title={seats.passengerTitle}>
          <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground"><Users className="size-3" />Seats</p>
          <p className={cn("mt-1 text-xl font-bold tabular-nums", seats.seatsAvailable === 0 ? "text-destructive" : seats.seatsAvailable < 10 ? "text-amber-600" : "text-emerald-600")}>{seats.seatsAvailable}<span className="ml-1 text-xs font-medium text-muted-foreground">/ {seats.totalSeats}</span></p>
          <p className="text-[10px] text-muted-foreground">available · {seats.bookedSeatCount} booked</p>
          <p className="mt-2 border-t border-border/60 pt-2 text-sm font-bold text-foreground">₹{schedule.routeId?.baseFare ?? "NA"}<span className="ml-1 text-[10px] font-normal text-muted-foreground">fare</span></p>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-4 border-t border-border/60 bg-muted/15 px-4 py-4 sm:px-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0 xl:w-[min(44%,430px)]"><ScheduleDutyFields schedule={schedule} model={model} dutyInfo={dutyInfo} /></div>
        <div className="min-w-0"><p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground sm:text-right">Actions</p><ScheduleActions schedule={schedule} model={model} /></div>
      </div>
    </article>
  );
}
