import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Calendar, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { ScheduleReturnTripFields } from "../ScheduleReturnTripFields";
import { weekDays } from "./schedulePresentation";
import { ScheduleAssignmentFields } from "./ScheduleAssignmentFields";
import { ScheduleTimingFields } from "./ScheduleTimingFields";

export function ScheduleCreateDialog({ model }) {
  const { drivers, isAddDialogOpen, setIsAddDialogOpen, isRecurring, setIsRecurring, selectedDays, setSelectedDays, isCancellationAllowed, setIsCancellationAllowed, scheduleSaving, returnTripEnabled, returnScheduleForm, setReturnScheduleForm, handleReturnTripEnabledChange, selectedOutboundRoute, handleScheduleTrip, resetForm, toggleDay } = model;
  return (
    <Dialog
      open={isAddDialogOpen}
      onOpenChange={(open) => {
        setIsAddDialogOpen(open);
        if (!open) resetForm();
      }}
    >
      <DialogTrigger asChild>
        <Button className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90">
          <Plus className="h-4 w-4" />
          Schedule Trip
        </Button>
      </DialogTrigger>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-3xl max-h-[90dvh] overflow-y-auto rounded-2xl border-border/70 p-5 sm:p-6">
        <DialogHeader className="pb-1">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <Calendar className="h-4 w-4 text-primary" />
            Schedule New Trip
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 pt-2">
          {/* Assignment */}
          <ScheduleAssignmentFields model={model} />

          <div className="border-t border-border" />

          {/* Schedule */}
          <ScheduleTimingFields model={model} />

          <ScheduleReturnTripFields
            enabled={returnTripEnabled}
            onEnabledChange={handleReturnTripEnabledChange}
            value={returnScheduleForm}
            onChange={setReturnScheduleForm}
            outboundRoute={selectedOutboundRoute}
            drivers={drivers}
            buses={model.buses}
            outboundBusId={model.scheduleForm.busId}
          />

          <div className="border-t border-border" />

          {/* Recurring */}
          <div className="rounded-lg border border-border bg-muted/30 p-3">
            <div className="flex items-center gap-2.5">
              <Checkbox
                id="recurring"
                checked={isRecurring}
                onCheckedChange={(checked) => {
                  const nextChecked = checked === true;
                  setIsRecurring(nextChecked);
                  if (!nextChecked) setSelectedDays([]);
                }}
              />
              <Label
                htmlFor="recurring"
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
              onClick={() => setIsAddDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleScheduleTrip}
              disabled={scheduleSaving}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {scheduleSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {scheduleSaving ? "Saving..." : "Schedule Trip"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
