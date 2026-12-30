import { ScheduleDailyStatusModal } from "../ScheduleDailyStatusModal";
import { dedupeInstancesByDate } from "./schedulePresentation";
import { ScheduleImpactDialog } from "./ScheduleImpactDialog";

export function ScheduleDailyStatusBridge({ model }) {
  const { routes, buses, drivers, instancesBySchedule, instancesLoadingBySchedule, instanceStatusUpdating, selectedRecurringDayBySchedule, instanceEditDraftBySchedule, instanceEditSavingBySchedule, isDailyStatusModalOpen, setIsDailyStatusModalOpen, dailyStatusScheduleId, setDailyStatusScheduleId, handleRecurringDayChange, handleInstanceDraftFieldChange, handleSaveInstanceEdit, handleInstanceStatusChange, handleDutyStatusChange, dailyStatusSchedule } = model;
  return (
    <><ScheduleDailyStatusModal
      open={isDailyStatusModalOpen}
      onOpenChange={(open) => {
        setIsDailyStatusModalOpen(open);
        if (!open) setDailyStatusScheduleId(null);
      }}
      schedule={dailyStatusSchedule}
      instancesLoading={Boolean(
        instancesLoadingBySchedule[dailyStatusScheduleId],
      )}
      instances={dedupeInstancesByDate(instancesBySchedule[dailyStatusScheduleId] || [])}
      routes={routes}
      buses={buses}
      drivers={drivers}
      selectedRecurringDay={
        selectedRecurringDayBySchedule[dailyStatusScheduleId]
      }
      recurringDayOptions={model.getScheduleTripOptions(dailyStatusSchedule)}
      legOptions={model.dailyStatusLegs}
      onLegChange={model.handleDailyDirectionChange}
      onRecurringDayChange={(value) =>
        dailyStatusSchedule &&
        handleRecurringDayChange(dailyStatusSchedule, value)
      }
      instanceDraft={instanceEditDraftBySchedule[dailyStatusScheduleId]}
      onDraftFieldChange={(key, value) =>
        dailyStatusScheduleId &&
        handleInstanceDraftFieldChange(dailyStatusScheduleId, key, value)
      }
      onSaveDraft={() =>
        dailyStatusScheduleId &&
        handleSaveInstanceEdit(dailyStatusScheduleId)
      }
      isSavingDraft={instanceEditSavingBySchedule[dailyStatusScheduleId] || model.impactBusy}
      instanceStatusUpdating={instanceStatusUpdating}
      onInstanceStatusChange={(instanceId, value) =>
        dailyStatusScheduleId &&
        handleInstanceStatusChange(
          dailyStatusScheduleId,
          instanceId,
          value,
        )
      }
      onInstanceDutyStatusChange={(instanceId, value) =>
        dailyStatusScheduleId &&
        handleDutyStatusChange(
          dailyStatusScheduleId,
          value,
          instanceId,
          Boolean(dailyStatusSchedule?.isRecurring),
        )
      }
    /><ScheduleImpactDialog impact={model.instanceImpact} busy={model.impactBusy} onConfirm={model.confirmInstanceImpact} onClose={() => model.setInstanceImpact(null)} /></>
  );
}
