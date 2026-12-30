import { Label } from "@/components/ui/label";
import { RideServiceFields } from "./RideServiceFields";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function ScheduleAssignmentFields({ model, editing = false }) {
  const { routes, buses, drivers, scheduleForm, setScheduleForm, handleScheduleTimingChange } = model;
  return (
    <div>
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
        Assignment
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">Route</Label>
          <Select
            value={scheduleForm.routeId}
            onValueChange={(value) =>
              handleScheduleTimingChange("routeId", value)
            }
          >
            <SelectTrigger className="h-9 w-full text-sm">
              <SelectValue placeholder="Select route" />
            </SelectTrigger>
            <SelectContent>
              {routes.map((route) => (
                <SelectItem key={route._id} value={route._id}>
                  {route.routeName ||
                    [
                      (editing ? route.source?.name ?? route.source : route.source?.name || route.source),
                      (editing ? route.destination?.name ?? route.destination : route.destination?.name || route.destination),
                    ]
                      .filter(Boolean)
                      .join(" → ")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">Bus</Label>
          <Select
            value={scheduleForm.busId}
            onValueChange={(value) =>
              setScheduleForm({ ...scheduleForm, busId: value })
            }
          >
            <SelectTrigger className="h-9 w-full text-sm">
              <SelectValue placeholder="Select bus" />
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
          <Label className="text-xs font-medium">Driver</Label>
          <Select
            value={scheduleForm.driverId}
            onValueChange={(value) =>
              setScheduleForm({ ...scheduleForm, driverId: value })
            }
          >
            <SelectTrigger className="h-9 w-full text-sm">
              <SelectValue placeholder="Select driver" />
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
      </div>
      <RideServiceFields value={scheduleForm.ridePlanService} onChange={(ridePlanService) => setScheduleForm((old) => ({ ...old, ridePlanService }))} />
    </div>
  );
}
