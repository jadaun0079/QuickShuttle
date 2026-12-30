import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Pencil, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { ScheduleReturnTripFields } from "../ScheduleReturnTripFields";
import { weekDays } from "./schedulePresentation";
import { ScheduleAssignmentFields } from "./ScheduleAssignmentFields";
import { ScheduleTimingFields } from "./ScheduleTimingFields";

export function ScheduleEditDialog({ model }) {
  const { drivers, isEditDialogOpen, setIsEditDialogOpen, isRecurring, setIsRecurring, selectedDays, setSelectedDays, isCancellationAllowed, setIsCancellationAllowed, scheduleSaving, returnTripEnabled, returnScheduleForm, setReturnScheduleForm, scheduleForm, setScheduleForm, handleReturnTripEnabledChange, selectedOutboundRoute, handleUpdateTrip, resetForm, toggleDay } = model;
  return (
    <Dialog
      open={isEditDialogOpen}
      onOpenChange={(open) => {
        setIsEditDialogOpen(open);
        if (!open) resetForm();
      }}
    >
      <DialogContent className="w-[calc(100vw-2rem)] max-w-3xl max-h-[90dvh] overflow-y-auto rounded-2xl border-border/70 p-5 sm:p-6">
        <DialogHeader className="pb-1">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <Pencil className="h-4 w-4 text-primary" />
            Edit Trip Schedule
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 pt-2">
          <ScheduleAssignmentFields model={model} editing />

          <div className="border-t border-border" />

          <ScheduleTimingFields model={model} editing />
          {isRecurring && <p className="text-xs leading-relaxed text-muted-foreground">
            Time changes apply to future trips and booked pickup/drop times. Running trips and custom Daily Status timings stay unchanged.
          </p>}

          <ScheduleReturnTripFields
            enabled={returnTripEnabled}
            onEnabledChange={handleReturnTripEnabledChange}
            value={returnScheduleForm}
            onChange={setReturnScheduleForm}
            outboundRoute={selectedOutboundRoute}
            drivers={drivers}
            buses={model.buses}
            outboundBusId={scheduleForm.busId}
          />

          <div className="border-t border-border" />

          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <div className="space-y-1.5 sm:w-44">
              <Label className="text-xs font-medium">Status</Label>
              <Select
                value={scheduleForm.status}
                onValueChange={(value) =>
                  setScheduleForm({ ...scheduleForm, status: value })
                }
              >
                <SelectTrigger className="h-9 w-full text-sm">
                  <SelectValue placeholder="Select status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="SCHEDULED">Scheduled</SelectItem>
                  <SelectItem value="IN_TRANSIT">In Transit</SelectItem>
                  <SelectItem value="HALTED_AT_STOP">At Stop</SelectItem>
                  <SelectItem value="COMPLETED">Completed</SelectItem>
                  {/* Recurring trips must be cancelled per-day from Daily Status,
                      never as a whole series from here. */}
                  {!isRecurring ? (
                    <SelectItem value="CANCELLED">Cancelled</SelectItem>
                  ) : null}
                </SelectContent>
              </Select>
              {isRecurring ? (
                <p className="text-[11px] leading-snug text-muted-foreground">
                  Kisi ek din ko cancel karne ke liye "Daily Status" kholein.
                </p>
              ) : null}
            </div>

            <div className="flex-1 rounded-lg border border-border bg-muted/30 p-3">
              <div className="flex items-center gap-2.5">
                <Checkbox
                  id="edit-recurring"
                  checked={isRecurring}
                  onCheckedChange={(checked) => {
                    const nextChecked = checked === true;
                    setIsRecurring(nextChecked);
                    if (!nextChecked) setSelectedDays([]);
                  }}
                />
                <Label
                  htmlFor="edit-recurring"
                  className="cursor-pointer text-sm font-medium"
                >
                  Recurring Trip
                </Label>
              </div>
              {isRecurring && (
                <div className="mt-3">
                  <p className="mb-2 text-xs text-muted-foreground">
                    Select days:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {weekDays.map((day) => (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleDay(day)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                          selectedDays.includes(day)
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-foreground hover:border-primary/50",
                        )}
                      >
                        {day}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-border bg-muted/30 p-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium">Allow User Cancellations</p>
                <p className="text-xs text-muted-foreground">Passengers can cancel their tickets for this trip</p>
              </div>
              <button
                type="button"
                onClick={() => setIsCancellationAllowed((v) => !v)}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  isCancellationAllowed ? "bg-primary" : "bg-muted-foreground/30",
                )}
                role="switch"
                aria-checked={isCancellationAllowed}
              >
                <span
                  className={cn(
                    "pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform",
                    isCancellationAllowed ? "translate-x-4" : "translate-x-0",
                  )}
                />
              </button>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              onClick={() => setIsEditDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleUpdateTrip}
              disabled={scheduleSaving}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {scheduleSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {scheduleSaving ? "Saving..." : "Update Trip"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
