import { Button } from "@/components/ui/button";
import { Choice, Field, Panel } from "./RidePlanShared";
import { Plus, Filter, RotateCcw } from "lucide-react";

export function ProductFilterBar({
  inputs,
  setInputs,
  filter,
  cityOptions,
  loading,
  apply,
  reset,
  canCreate,
  onCreate,
}) {
  const hasActiveFilters = Boolean(filter.q || filter.status || filter.family || filter.cityId);

  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-foreground">Plan catalogue</h2>
          <p className="text-sm text-muted-foreground">
            Save drafts, configure prices and terms, then publish a reviewed version.
          </p>
        </div>
        {canCreate && (
          <Button
            disabled={loading}
            onClick={onCreate}
            className="bg-[#003152] hover:bg-[#00253e] text-white shadow-sm font-semibold flex items-center gap-1.5"
          >
            <Plus className="size-4" />
            <span>Create ride plan</span>
          </Button>
        )}
      </div>

      {/* Unified 4-Column Grid with Dropdowns and Inputs of Identical Height */}
      <div className="mt-5 grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field
          label="Search plans"
          type="search"
          value={inputs.q}
          onChange={(event) => setInputs((old) => ({ ...old, q: event.target.value }))}
          onKeyDown={(event) => { if (event.key === "Enter") apply(); }}
          placeholder="Plan name or code"
          help="Search saved plan names and internal codes. Results are fetched in pages."
        />
        <Choice
          label="Plan status"
          value={inputs.status}
          onChange={(status) => setInputs((old) => ({ ...old, status }))}
          options={[
            { value: "", label: "All statuses" },
            ...["PUBLISHED", "DRAFT", "PAUSED", "ARCHIVED"].map((val) => ({
              value: val,
              label: val[0] + val.slice(1).toLowerCase(),
            })),
          ]}
          help="Draft is not sold; Published sells when live; Paused/Archived stop new sales."
        />
        <Choice
          label="Plan type"
          value={inputs.family}
          onChange={(family) => setInputs((old) => ({ ...old, family }))}
          options={[
            { value: "", label: "All plan types" },
            { value: "RIDE_PACK", label: "Ride Pack" },
            { value: "FLEXI", label: "Flexi Pass" },
            { value: "PAY_PER_TRIP", label: "Existing paid-ride catalogue" },
          ]}
          help="Ride Packs provide credits; Flexi creates scheduled calendars."
        />
        <Choice
          label="City"
          value={inputs.cityId}
          onChange={(cityId) => setInputs((old) => ({ ...old, cityId }))}
          options={cityOptions}
          help="Filters explicit city coverage and all-eligible plans."
        />
      </div>

      {/* Filter Action Buttons & Active Filters Bar */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/50 pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            disabled={loading}
            onClick={apply}
            className="bg-[#003152] hover:bg-[#00253e] text-white shadow-xs font-medium flex items-center gap-1.5"
          >
            <Filter className="size-4" />
            <span>Apply filters</span>
          </Button>
          <Button
            variant="outline"
            disabled={loading}
            onClick={reset}
            className="border-slate-200 hover:bg-slate-100 flex items-center gap-1.5"
          >
            <RotateCcw className="size-4" />
            <span>Reset</span>
          </Button>
        </div>
        {hasActiveFilters && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">Active:</span>
            {filter.q && <span className="rounded bg-muted px-2 py-0.5 font-mono">"{filter.q}"</span>}
            {filter.status && <span className="rounded bg-muted px-2 py-0.5">{filter.status}</span>}
            {filter.family && <span className="rounded bg-muted px-2 py-0.5">{filter.family}</span>}
            {filter.cityId && <span className="rounded bg-muted px-2 py-0.5">City: {filter.cityId}</span>}
          </div>
        )}
      </div>
    </Panel>
  );
}

