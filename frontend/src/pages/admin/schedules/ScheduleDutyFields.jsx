import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { dutyStatusStyles, formatDutyStatusLabel } from "./schedulePresentation";

export function ScheduleDutyFields({ schedule, model, dutyInfo }) {
  const { instanceStatusUpdating, handleDutyStatusChange, todayServiceDateKey, selectedInstanceIdBySchedule,
    updateSelectedInstanceId, fetchScheduleInstances, getScheduleTripOptions } = model;
  const fixedDuty = Boolean(schedule.isRecurring && !dutyInfo.instanceId);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="min-w-0 space-y-1.5">
        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Duty</p>
        {fixedDuty ? <span className={cn("inline-flex rounded-lg border px-2.5 py-2 text-xs font-bold", dutyStatusStyles[dutyInfo.dutyStatus] || dutyStatusStyles.PENDING)}>
          {dutyInfo.dutyStatus === "NO_TRIP_TODAY" ? "No trip today" : formatDutyStatusLabel(dutyInfo.dutyStatus)}
        </span> : <Select value={dutyInfo.dutyStatus} disabled={Boolean(instanceStatusUpdating[`${schedule._id}:${dutyInfo.instanceId}:duty`])}
          onValueChange={(value) => handleDutyStatusChange(schedule._id, value, dutyInfo.instanceId, Boolean(schedule.isRecurring))}>
          <SelectTrigger className={cn("h-10 w-full rounded-xl text-[11px] font-bold", dutyStatusStyles[dutyInfo.dutyStatus] || dutyStatusStyles.PENDING)}><SelectValue /></SelectTrigger>
          <SelectContent>{Object.keys(dutyStatusStyles).filter((status) => status !== "NO_TRIP_TODAY").map((status) =>
            <SelectItem key={status} value={status}>{formatDutyStatusLabel(status)}</SelectItem>)}</SelectContent>
        </Select>}
        <p className="text-[10px] text-muted-foreground">{schedule.isRecurring && dutyInfo.instanceId ? `Today's duty · ${todayServiceDateKey}` : fixedDuty ? "Today's duty alert" : "Trip duty"}
          {dutyInfo.attemptCount > 0 ? ` · Attempt ${dutyInfo.attemptCount}` : ""}</p>
      </div>
      {schedule.isRecurring ? <div className="min-w-0 space-y-1.5">
        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Recurring day</p>
        <Select value={selectedInstanceIdBySchedule[schedule._id] || ""} onValueChange={(value) => updateSelectedInstanceId(schedule._id, value)}
          onOpenChange={(open) => { if (open) fetchScheduleInstances(schedule._id); }}>
          <SelectTrigger className="h-10 w-full rounded-xl text-xs"><SelectValue placeholder="Select day" /></SelectTrigger>
          <SelectContent>{getScheduleTripOptions(schedule).map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
        </Select>
      </div> : null}
    </div>
  );
}
