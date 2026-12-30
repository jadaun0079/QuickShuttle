import { CalendarDays, Loader2, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { DataTablePagination } from "@/components/dashboard/DataTablePagination";
import { ScheduleCard } from "./ScheduleCard";

export function SchedulesList({ model }) {
  const { schedules, filteredSchedules, paginatedSchedules, loading, safeCurrentPage, pageSize, setCurrentPage, setPageSize } = model;
  const [refreshing, setRefreshing] = useState(false);
  const enabledCount = useMemo(() => schedules.filter((schedule) => schedule.isEnabled !== false).length, [schedules]);
  const refreshSchedules = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await model.fetchAllData({ silent: true });
    } finally {
      setRefreshing(false);
    }
  };
  return (
    <section className="min-w-0 space-y-4" aria-label="Trip schedules">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div><h1 className="text-lg font-bold text-foreground">Trip Schedules</h1><p className="mt-1 text-xs text-muted-foreground">Manage trip visibility, assignments and daily duty.</p></div>
        {!loading ? <div className="flex flex-wrap items-center gap-2 text-xs">
          <button type="button" onClick={() => void refreshSchedules()} disabled={refreshing} title="Refresh scheduled trips" aria-label="Refresh scheduled trips"
            className="inline-flex size-9 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60">
            <RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} />
          </button>
          <span className="rounded-full border border-border bg-card px-3 py-1.5 font-semibold">{filteredSchedules.length}{schedules.length !== filteredSchedules.length ? ` of ${schedules.length}` : ""} trips</span>
          <span className="rounded-full bg-emerald-500/10 px-3 py-1.5 font-semibold text-emerald-700 dark:text-emerald-400">{enabledCount} On</span>
          <span className="rounded-full bg-muted px-3 py-1.5 font-semibold text-muted-foreground">{schedules.length - enabledCount} Off</span>
        </div> : null}
      </div>
      {loading ? <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-2xl border border-border/70 bg-card"><Loader2 className="size-6 animate-spin text-primary" /><p className="text-sm text-muted-foreground">Loading schedules…</p></div>
        : !filteredSchedules.length ? <div className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card p-6 text-center"><CalendarDays className="size-9 text-muted-foreground/40" /><p className="text-sm font-semibold text-foreground">{schedules.length ? "No schedules match the current search or filter." : "No scheduled trips yet"}</p>{!schedules.length ? <p className="text-xs text-muted-foreground">Click “Schedule Trip” to get started.</p> : null}</div>
          : <div className="space-y-4">{paginatedSchedules.map((schedule) => <ScheduleCard key={schedule._id} schedule={schedule} model={model} />)}</div>}
      <div className="rounded-2xl border-border/70 bg-card px-4 sm:px-5">
        <DataTablePagination totalItems={filteredSchedules.length} currentPage={safeCurrentPage} pageSize={pageSize} onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize} itemLabel="schedules" loading={loading} hidden={loading || !filteredSchedules.length} />
      </div>
    </section>
  );
}
