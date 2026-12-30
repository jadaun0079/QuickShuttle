import { Loader2, Pencil, Trash2 } from "lucide-react";
import { adminApi } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { CopyActionButton } from "@/components/dashboard/CopyActionButton";

export function ScheduleActions({ schedule, model }) {
  const { visibilityUpdating, handleVisibilityChange, selectedInstanceIdBySchedule, handleOpenEditSelectedDay,
    handleOpenDailyStatusModal, handleEditClick, handleDeleteTrip, fetchAllData } = model;
  const enabled = schedule.isEnabled !== false;
  const pending = Boolean(visibilityUpdating[schedule._id]);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-background px-3">
        {pending ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : null}
        <span className="text-xs font-semibold text-muted-foreground">Trip</span>
        <Switch checked={enabled} disabled={pending} onCheckedChange={(value) => handleVisibilityChange(schedule._id, value)}
          aria-label={`Turn ${enabled ? "Off" : "On"} ${model.getScheduleRouteName(schedule)}`}
          className="h-6 w-11 [&_[data-slot=switch-thumb]]:size-5" />
        <span className={`min-w-6 text-xs font-bold ${enabled ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}`}>{enabled ? "On" : "Off"}</span>
      </label>
      <div className="flex flex-wrap items-center gap-1.5">
        {schedule.isRecurring ? <>
          <Button variant="outline" size="sm" className="h-10 rounded-xl px-3 text-xs" disabled={!selectedInstanceIdBySchedule[schedule._id]}
            onClick={() => handleOpenEditSelectedDay(schedule)}>Edit Day</Button>
          <Button variant="outline" size="sm" className="h-10 rounded-xl px-3 text-xs" onClick={() => handleOpenDailyStatusModal(schedule)}>Daily</Button>
        </> : null}
        <CopyActionButton variant="ghost" className="h-10 w-10 shrink-0 rounded-xl hover:bg-primary/10 hover:text-primary"
          label="Copy scheduled trip" confirmMessage="Create a new trip with the same route, bus, driver and dates/times (including return, if enabled)? Bookings, daily overrides and duty history will not be copied."
          onCopy={() => adminApi.copySchedule(schedule._id)} onCopied={() => fetchAllData()} />
        <Button variant="ghost" size="icon" aria-label="Edit trip" className="h-10 w-10 rounded-xl hover:bg-primary/10 hover:text-primary" onClick={() => handleEditClick(schedule)}><Pencil className="size-4" /></Button>
        <Button variant="ghost" size="icon" aria-label="Delete trip" className="h-10 w-10 rounded-xl text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => handleDeleteTrip(schedule._id)}><Trash2 className="size-4" /></Button>
      </div>
    </div>
  );
}
