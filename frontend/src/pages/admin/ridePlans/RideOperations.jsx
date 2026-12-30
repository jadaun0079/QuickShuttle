import { useCallback, useEffect, useRef, useState } from "react";
import { Header } from "@/components/dashboard/Header";
import { Button } from "@/components/ui/button";
import { ridePlansApi } from "@/lib/api";
import { useRidePlanAccess } from "./useRidePlanAccess";
import { EditorDialog, Empty, Failure, RidePlanNav } from "./RidePlanShared";
import { OperationsFilterBar } from "./OperationsFilterBar";
import { OperationsTable } from "./OperationsTable";
import { OperationAction } from "./OperationAction";
import { OperationDetails } from "./OperationDetails";
import { listItems } from "./ridePlanAdapters";
import { ChevronDown, Loader2 } from "lucide-react";

const collections = [
  { value: "product-purchases", label: "Purchases & payments" },
  { value: "entitlements", label: "Owned packs & passes" },
  { value: "ride-reservations", label: "Dated rides & tickets" },
  { value: "fee-obligations", label: "Cancellation fees" },
];

const emptyFilter = () => ({ status: "", search: "", ownerId: "" });

export default function RideOperations() {
  const access = useRidePlanAccess();
  const [collection, setCollection] = useState("product-purchases");
  const [filter, setFilter] = useState(emptyFilter);
  const [inputs, setInputs] = useState(emptyFilter);
  const [rows, setRows] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [detail, setDetail] = useState(null);
  const [action, setAction] = useState(null);

  const sequence = useRef(0);
  const detailSequence = useRef(0);

  const load = useCallback(
    async (nextCursor = null) => {
      const request = ++sequence.current;
      setBusy(true);
      setError(null);
      try {
        const response = await ridePlansApi.records(collection, {
          ...filter,
          cursor: nextCursor,
          limit: 25,
        });
        if (request !== sequence.current) return;
        setRows((old) =>
          nextCursor ? [...old, ...listItems(response.data)] : listItems(response.data)
        );
        setCursor(response.data?.nextCursor || null);
      } catch (failure) {
        if (request === sequence.current) setError(failure);
      } finally {
        if (request === sequence.current) setBusy(false);
      }
    },
    [collection, filter]
  );

  useEffect(() => {
    setRows([]);
    setCursor(null);
    void load();
    return () => {
      sequence.current += 1;
      detailSequence.current += 1;
    };
  }, [load]);

  const open = async (row) => {
    const request = ++detailSequence.current;
    setBusy(true);
    setError(null);
    try {
      const response = await ridePlansApi.record(collection, row._id);
      if (request === detailSequence.current) setDetail(response.data);
    } catch (failure) {
      if (request === detailSequence.current) setError(failure);
    } finally {
      if (request === detailSequence.current) setBusy(false);
    }
  };

  const apply = () => {
    if (inputs.search && !/^[a-f\d]{24}$/i.test(inputs.search.trim())) {
      setError(
        new Error(
          "Exact record ID must be a 24-character database record reference. Choose a passenger to browse their records instead."
        )
      );
      return;
    }
    setFilter({ ...inputs, search: inputs.search.trim() });
  };

  const reset = () => {
    setInputs(emptyFilter());
    setFilter(emptyFilter());
  };

  const onCollectionChange = (value) => {
    setCollection(value);
    setInputs(emptyFilter());
    setFilter(emptyFilter());
    setDetail(null);
  };

  return (
    <div>
      <Header
        title="Purchases & rides"
        subtitle="Find a passenger’s purchase, owned plan, dated ticket or cancellation fee"
      />
      <div className="space-y-6 p-4 sm:p-6">
        <RidePlanNav />
        <Failure error={error || access.error} />

        {/* Filter Bar */}
        <OperationsFilterBar
          collections={collections}
          collection={collection}
          onCollectionChange={onCollectionChange}
          inputs={inputs}
          setInputs={setInputs}
          filter={filter}
          busy={busy}
          apply={apply}
          reset={reset}
          refresh={() => load()}
        />

        {busy && !rows.length && (
          <p role="status" className="text-sm text-muted-foreground">
            Loading operational records…
          </p>
        )}

        {/* Table View */}
        {!rows.length ? (
          <Empty loading={busy}>No matching records. Try another passenger or state.</Empty>
        ) : (
          <OperationsTable
            collection={collection}
            rows={rows}
            busy={busy}
            access={access}
            onOpen={open}
            onAction={setAction}
          />
        )}

        {/* Bottom Load More & Summary Bar */}
        {rows.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card px-5 py-3.5 shadow-xs">
            <div className="text-sm text-muted-foreground">
              Loaded <span className="font-semibold text-foreground">{rows.length}</span> records
              {cursor ? " · more records available" : " · all matching records loaded"}
            </div>
            {cursor && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => load(cursor)}
                className="flex items-center gap-1.5 border-slate-200 hover:bg-slate-100 text-xs font-medium"
              >
                {busy ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    <span>Loading…</span>
                  </>
                ) : (
                  <>
                    <span>Load more records</span>
                    <ChevronDown className="size-4" />
                  </>
                )}
              </Button>
            )}
          </div>
        )}

        {/* Record Details Modal */}
        {detail && (
          <EditorDialog
            open
            onClose={() => setDetail(null)}
            title="Record details"
            help="Review purchased benefits, actual ticket dates, original payment sources and recorded activity. Financial states remain authoritative on the server."
          >
            <OperationDetails record={detail} />
          </EditorDialog>
        )}

        {/* Operations Action Modal */}
        {action && (
          <OperationAction
            target={action}
            onClose={() => setAction(null)}
            onSaved={() => {
              setDetail(null);
              void load();
            }}
          />
        )}
      </div>
    </div>
  );
}
