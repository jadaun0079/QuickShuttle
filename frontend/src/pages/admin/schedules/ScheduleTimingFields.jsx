import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ScheduleTimingFields({ model, editing = false }) {
  const { scheduleForm, setScheduleForm, handleScheduleTimingChange } = model;
  return (
    <div>
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
        Schedule
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">Departure Date</Label>
          <Input
            id={`${editing ? "edit-" : ""}date`}
            type="date"
            className="h-9 text-sm"
            value={scheduleForm.departureDate}
            onChange={(e) => handleScheduleTimingChange("departureDate", e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">Departure Time</Label>
          <Input
            id={`${editing ? "edit-" : ""}departureTime`}
            type="time"
            className="h-9 text-sm"
            value={scheduleForm.departureTime}
            onChange={(e) =>
              handleScheduleTimingChange("departureTime", e.target.value)
            }
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">Arrival Date</Label>
          <Input
            id={`${editing ? "edit-" : ""}arrivalDate`}
            type="date"
            className="h-9 text-sm"
            value={scheduleForm.arrivalDate}
            onChange={(e) =>
              setScheduleForm({
                ...scheduleForm,
                arrivalDate: e.target.value,
              })
            }
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">Arrival Time</Label>
          <Input
            id={`${editing ? "edit-" : ""}arrivalTime`}
            type="time"
            className="h-9 text-sm"
            value={scheduleForm.arrivalTime}
            onChange={(e) =>
              setScheduleForm({
                ...scheduleForm,
                arrivalTime: e.target.value,
              })
            }
          />
        </div>
      </div>
    </div>
  );
}
