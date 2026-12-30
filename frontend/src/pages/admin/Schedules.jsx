import { Header } from "@/components/dashboard/Header";
import { useSchedules } from "./schedules/useSchedules";
import { SchedulesToolbar } from "./schedules/SchedulesToolbar";
import { SchedulesList } from "./schedules/SchedulesList";
import { ScheduleCreateDialog } from "./schedules/ScheduleCreateDialog";
import { ScheduleEditDialog } from "./schedules/ScheduleEditDialog";
import { ScheduleDailyStatusBridge } from "./schedules/ScheduleDailyStatusBridge";

export default function Schedules() {
  const model = useSchedules();
  return (
    <div className="flex min-w-0 flex-col">
      <Header title="Trip Scheduling" subtitle="Plan and manage your fleet trips" />
      <div className="min-w-0 flex-1 space-y-6 bg-muted/20 p-4 sm:p-6">
        <SchedulesToolbar model={model} action={<ScheduleCreateDialog model={model} />} />
        <SchedulesList model={model} />
        <ScheduleEditDialog model={model} />
        <ScheduleDailyStatusBridge model={model} />
      </div>
    </div>
  );
}
