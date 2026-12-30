import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function ScheduleDailyTripEditor({ schedule, routes, buses, drivers, selectedRecurringDay, onRecurringDayChange, recurringDayOptions, instanceDraft, onDraftFieldChange, onSaveDraft, isSavingDraft, instancesLoading }) {
  const routeOptions = schedule?.routeId?._id && !routes.some((route) => String(route._id) === String(schedule.routeId._id))
    ? [...routes, schedule.routeId] : routes;
  return (
            <div className="rounded-md border border-border bg-background p-3 sm:p-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-9">
                <div className="space-y-1 xl:col-span-2">
                  <Label className="text-xs text-muted-foreground">Journey date</Label>
                  <Select value={selectedRecurringDay || ""} onValueChange={onRecurringDayChange}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select dated journey" />
                    </SelectTrigger>
                    <SelectContent>
                      {recurringDayOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {instanceDraft?.instanceId ? (
                  <>
                    <div className="space-y-1 xl:col-span-2">
                      <Label className="text-xs text-muted-foreground">Route</Label>
                      <Select value={instanceDraft?.routeId || ""} onValueChange={(value) => onDraftFieldChange("routeId", value)}>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Route" />
                        </SelectTrigger>
                        <SelectContent>
                          {routeOptions.map((route) => (
                            <SelectItem key={route._id} value={route._id}>
                              {route.routeName ||
                                [
                                  route.source?.name || route.source,
                                  route.destination?.name || route.destination,
                                ]
                                  .filter(Boolean)
                                  .join(" → ")}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1 xl:col-span-1">
                      <Label className="text-xs text-muted-foreground">Bus</Label>
                      <Select value={instanceDraft?.busId || ""} onValueChange={(value) => onDraftFieldChange("busId", value)}>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Bus" />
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

                    <div className="space-y-1 xl:col-span-1">
                      <Label className="text-xs text-muted-foreground">Driver</Label>
                      <Select value={instanceDraft?.driverId || ""} onValueChange={(value) => onDraftFieldChange("driverId", value)}>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Driver" />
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

                    <div className="space-y-1 xl:col-span-1">
                      <Label className="text-xs text-muted-foreground">Date</Label>
                      <Input type="date" value={instanceDraft?.date || ""} onChange={(e) => onDraftFieldChange("date", e.target.value)} />
                    </div>

                    <div className="space-y-1 xl:col-span-1">
                      <Label className="text-xs text-muted-foreground">Departure</Label>
                      <Input
                        type="time"
                        value={instanceDraft?.departureTime || ""}
                        onChange={(e) => onDraftFieldChange("departureTime", e.target.value)}
                      />
                    </div>

                    <div className="space-y-1 xl:col-span-1">
                      <Label className="text-xs text-muted-foreground">Arrival Date</Label>
                      <Input
                        type="date"
                        value={instanceDraft?.arrivalDate || ""}
                        onChange={(e) => onDraftFieldChange("arrivalDate", e.target.value)}
                      />
                    </div>

                    <div className="space-y-1 xl:col-span-1">
                      <Label className="text-xs text-muted-foreground">Arrival</Label>
                      <Input
                        type="time"
                        value={instanceDraft?.arrivalTime || ""}
                        onChange={(e) => onDraftFieldChange("arrivalTime", e.target.value)}
                      />
                    </div>

                    <div className="space-y-1 xl:col-span-1">
                      <Label className="text-xs text-muted-foreground">Status</Label>
                      <Select value={instanceDraft?.status || "SCHEDULED"} onValueChange={(value) => onDraftFieldChange("status", value)}>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="SCHEDULED">Scheduled</SelectItem>
                          <SelectItem value="ONGOING">In Transit</SelectItem>
                          <SelectItem value="COMPLETED">Completed</SelectItem>
                          <SelectItem value="CANCELLED">Cancelled</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex items-end xl:col-span-1">
                      <Button className="w-full" onClick={onSaveDraft} disabled={Boolean(isSavingDraft || instancesLoading)}>
                        {isSavingDraft ? "Saving..." : "Save Day Trip"}
                      </Button>
                    </div>
                  </>
                ) : null}
              </div>
            </div>
  );
}
