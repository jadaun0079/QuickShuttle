import { useCallback, useEffect, useRef, useState } from "react";
import { Header } from "@/components/dashboard/Header";
import { Button } from "@/components/ui/button";
import { ridePlansApi } from "@/lib/api";
import { Empty, Failure, Field, RidePlanNav } from "./RidePlanShared";
import { ProductEditor } from "./ProductEditor";
import { ProductTable } from "./ProductTable";
import { ProductSalesDialog } from "./ProductSalesDialog";
import { ProductSaleExpiryDialog } from "./ProductSaleExpiryDialog";
import { ProductPagination } from "./ProductPagination";
import { ProductFilterBar } from "./ProductFilterBar";
import { hasPermission, listItems, operationKey } from "./ridePlanAdapters";

const blankFilters = { q: '', status: '', cityId: '', family: '' };

export default function RideProducts() {
  const [data, setData] = useState({ items: [], permissions: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState(blankFilters);
  const [inputs, setInputs] = useState(blankFilters);
  const [cityOptions, setCityOptions] = useState([{ value: '', label: 'All cities' }]);
  const [editor, setEditor] = useState(null);
  const [salesAction, setSalesAction] = useState(null);
  const [saleExpiry, setSaleExpiry] = useState(null);
  const [seedReason, setSeedReason] = useState('');
  const [cursor, setCursor] = useState('');
  const [history, setHistory] = useState([]);
  const [revision, setRevision] = useState(0);

  const request = useRef(0);
  const can = (permission) => hasPermission(data.permissions, permission);
  const load = useCallback(() => setRevision((old) => old + 1), []);

  useEffect(() => {
    let isMounted = true;
    ridePlansApi.lookups({ type: 'cities', limit: 50 })
      .then((res) => {
        if (!isMounted) return;
        const cities = (res.data?.items || []).map((c) => ({
          value: String(c.value),
          label: c.label || c.value,
        }));
        setCityOptions([{ value: '', label: 'All cities' }, ...cities]);
      })
      .catch(() => {});
    return () => { isMounted = false; };
  }, []);

  useEffect(() => {
    const current = ++request.current;
    setLoading(true);
    setError(null);
    ridePlansApi.products({ ...filter, cursor, limit: 24 })
      .then((response) => {
        if (current === request.current) {
          setData({ ...response.data, items: listItems(response.data) });
        }
      })
      .catch((failure) => {
        if (current === request.current) setError(failure);
      })
      .finally(() => {
        if (current === request.current) setLoading(false);
      });
    return () => { request.current++; };
  }, [filter, cursor, revision]);

  const seed = async () => {
    if (loading) return;
    setError(null);
    try {
      if (seedReason.trim().length < 4) throw new Error('Enter a meaningful reason of at least four characters.');
      setLoading(true);
      await ridePlansApi.seedDrafts({ reason: seedReason.trim(), idempotencyKey: operationKey() });
      setSeedReason('');
      load();
    } catch (failure) {
      setError(failure);
      setLoading(false);
    }
  };

  const apply = () => {
    setCursor('');
    setHistory([]);
    setFilter({ ...inputs, q: inputs.q.trim() });
  };

  const reset = () => {
    setInputs(blankFilters);
    setFilter(blankFilters);
    setCursor('');
    setHistory([]);
  };

  return (
    <div>
      <Header
        title="Ride plans"
        subtitle="Create, review and manage flexible ride packs and scheduled Flexi passes"
      />
      <div className="space-y-6 p-4 sm:p-6">
        <RidePlanNav />
        <Failure error={error} />

        {/* Filter Bar */}
        <ProductFilterBar
          inputs={inputs}
          setInputs={setInputs}
          filter={filter}
          cityOptions={cityOptions}
          loading={loading}
          apply={apply}
          reset={reset}
          canCreate={can('ride_catalogue_edit')}
          onCreate={() => setEditor({})}
        />

        {loading && <p role="status" className="text-sm text-muted-foreground">Loading plans…</p>}

        {/* Plans Table View */}
        {!data.items.length ? (
          <Empty loading={loading}>No plans match. Create a draft or adjust the filters.</Empty>
        ) : (
          <ProductTable
            items={data.items}
            loading={loading}
            canEdit={can('ride_catalogue_edit')}
            canPublish={can('ride_catalogue_publish')}
            onEdit={(product) => setEditor(product)}
            onSalesAction={(product, action) => setSalesAction({ product, action })}
            onSaleExpiry={setSaleExpiry}
          />
        )}

        {/* Pagination Bar */}
        <ProductPagination
          itemCount={data.items.length}
          pageIndex={history.length + 1}
          hasPrevious={Boolean(history.length)}
          hasNext={Boolean(data.nextCursor)}
          loading={loading}
          onPrevious={() => {
            setCursor(history.at(-1));
            setHistory((old) => old.slice(0, -1));
          }}
          onNext={() => {
            setHistory((old) => [...old, cursor]);
            setCursor(data.nextCursor);
          }}
        />

        {/* Development Utilities Panel */}
        {can('ride_catalogue_edit') && (
          <details className="rounded-xl border border-border/80 bg-card p-4 transition-all">
            <summary className="cursor-pointer text-sm font-semibold text-muted-foreground hover:text-foreground">
              Development utilities · sample drafts
            </summary>
            <p className="my-3 text-sm text-muted-foreground">
              Creates missing sample drafts only. Existing records stay intact. Samples require approved prices, tax and policies before publication.
            </p>
            <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
              <Field
                label="Sample creation reason"
                required
                minLength={4}
                value={seedReason}
                onChange={(event) => setSeedReason(event.target.value)}
                help="Audit reason for explicitly creating development samples. This action does not publish products."
              />
              <Button variant="outline" disabled={loading} onClick={seed}>
                Create missing sample drafts
              </Button>
            </div>
          </details>
        )}

        {salesAction && <ProductSalesDialog key={`${salesAction.product._id}:${salesAction.action}`} selection={salesAction}
          onClose={() => setSalesAction(null)} onSaved={load} />}
        {saleExpiry && <ProductSaleExpiryDialog key={saleExpiry._id} product={saleExpiry}
          onClose={() => setSaleExpiry(null)} onSaved={load} />}

        {/* Modal Editor */}
        {editor && (
          <ProductEditor
            key={editor._id || 'new'}
            product={editor._id ? editor : null}
            canEdit={can('ride_catalogue_edit')}
            canPublish={can('ride_catalogue_publish')}
            onClose={() => setEditor(null)}
            onSaved={load}
          />
        )}
      </div>
    </div>
  );
}
