import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { statusLabels } from "./schedulePresentation";

const FILTERS = ["SCHEDULED", "IN_TRANSIT", "COMPLETED", "CANCELLED", "NO_TRIP_TODAY", "HALTED_AT_STOP", "EMERGENCY"];

export function SchedulesToolbar({ model, action }) {
  const { searchTerm, setSearchTerm, statusFilter, setStatusFilter } = model;
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
      <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row">
        <div className="relative w-full sm:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search schedules" placeholder="Search route, bus or driver" className="h-11 rounded-xl pl-10"
            value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger aria-label="Filter by trip status" className="h-11 w-full rounded-xl sm:w-48"><SelectValue placeholder="All Status" /></SelectTrigger>
          <SelectContent><SelectItem value="all">All Status</SelectItem>
            {FILTERS.map((status) => <SelectItem key={status} value={status}>{statusLabels[status]}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="shrink-0 [&_button]:min-h-11 [&_button]:w-full sm:[&_button]:w-auto">{action}</div>
    </div>
  );
}
