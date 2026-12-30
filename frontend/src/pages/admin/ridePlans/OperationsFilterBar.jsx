import { Button } from "@/components/ui/button";
import { Choice, Field, Panel, friendly } from "./RidePlanShared";
import { PassengerPicker } from "./PassengerPicker";
import { recordStatuses } from "./operationFormAdapters";
import { Filter, RotateCcw, RefreshCw } from "lucide-react";

export function OperationsFilterBar({
  collections,
  collection,
  onCollectionChange,
  inputs,
  setInputs,
  filter,
  busy,
  apply,
  reset,
  refresh,
}) {
  const hasActiveFilters = Boolean(filter.status || filter.search || filter.ownerId);

  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-foreground">Purchases & operations</h2>
          <p className="text-sm text-muted-foreground">
            Audit passenger purchases, active plan benefits, dated boarding tickets and cancellation fees.
          </p>
        </div>
      </div>

      {/* 4-Column Aligned Grid */}
      <div className="mt-5 grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Choice
          label="Record type"
          help="Purchases track payments; owned plans track rides; dated rides are tickets; fees are separate obligations."
          options={collections}
          value={collection}
          onChange={onCollectionChange}
        />

        <PassengerPicker
          label="Passenger"
          value={inputs.ownerId}
          onChange={(ownerId) => setInputs((old) => ({ ...old, ownerId }))}
          help="Search by name or phone. Saved ID is submitted automatically."
        />

        <Choice
          label="State"
          help="Filter by the lifecycle state for this record type."
          value={inputs.status}
          options={[
            { value: "", label: "All states" },
            ...(recordStatuses[collection] || []).map((val) => ({
              value: val,
              label: friendly(val),
            })),
          ]}
          onChange={(status) => setInputs((old) => ({ ...old, status }))}
        />

        <Field
          label="Exact record ID"
          optional
          placeholder="24-char record reference"
          help="Optional 24-character database record reference from a support case."
          value={inputs.search}
          onChange={(event) => setInputs((old) => ({ ...old, search: event.target.value }))}
          onKeyDown={(event) => {
            if (event.key === "Enter") apply();
          }}
        />
      </div>

      {/* Action Row */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/50 pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            disabled={busy}
            onClick={apply}
            className="bg-[#003152] hover:bg-[#00253e] text-white shadow-xs font-medium flex items-center gap-1.5"
          >
            <Filter className="size-4" />
            <span>Apply filters</span>
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={reset}
            className="border-slate-200 hover:bg-slate-100 flex items-center gap-1.5"
          >
            <RotateCcw className="size-4" />
            <span>Reset</span>
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={refresh}
            className="border-slate-200 hover:bg-slate-100 flex items-center gap-1.5"
          >
            <RefreshCw className="size-4" />
            <span>Refresh</span>
          </Button>
        </div>

        {hasActiveFilters && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">Active:</span>
            {filter.status && <span className="rounded bg-muted px-2 py-0.5">{friendly(filter.status)}</span>}
            {filter.ownerId && <span className="rounded bg-muted px-2 py-0.5 font-mono">Passenger ID: {filter.ownerId.slice(-6)}</span>}
            {filter.search && <span className="rounded bg-muted px-2 py-0.5 font-mono">ID: {filter.search}</span>}
          </div>
        )}
      </div>
    </Panel>
  );
}

