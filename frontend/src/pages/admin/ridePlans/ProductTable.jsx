import { Button } from "@/components/ui/button";
import { StatusBadge } from "./RidePlanShared";
import { dateLabel, money } from "./ridePlanAdapters";
import { AlertTriangle } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { PRODUCT_STATUS } from "./productLifecycle";

export function ProductTable({ items, loading, canEdit, canPublish, onEdit, onSalesAction, onSaleExpiry }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] border-collapse text-left text-sm">
          <thead className="border-b border-border bg-slate-50/80 dark:bg-slate-900/60 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-5 py-3.5">Plan Name & Code</th>
              <th className="px-4 py-3.5">Type & Mode</th>
              <th className="px-4 py-3.5">Rides & Validity</th>
              <th className="px-4 py-3.5">Price</th>
              <th className="px-4 py-3.5">Coverage</th>
              <th className="px-4 py-3.5 text-center">Status</th>
              <th className="px-4 py-3.5 text-center">New sales</th>
              <th className="px-5 py-3.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {items.map((product) => {
              const prices = product.configuredPrices || [];
              const quotedPrice = product.price?.amountPaise;
              const amount = quotedPrice ?? (prices.length === 1 ? prices[0].amountPaise : null);
              const isDraft = product.status === PRODUCT_STATUS.DRAFT;
              const onSale = product.status === PRODUCT_STATUS.PUBLISHED;
              const canToggle = onSale || product.status === PRODUCT_STATUS.PAUSED;
              const hasMissingSetup = Boolean(product.readiness?.missing?.length);

              return (
                <tr
                  key={product._id}
                  className="group transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-900/50"
                >
                  {/* Plan Name & Code */}
                  <td className="px-5 py-4 align-top">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-foreground text-base group-hover:text-[#003152] transition-colors">
                          {product.name}
                        </span>
                        {product.sample && (
                          <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 border border-indigo-200">
                            Sample draft
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span className="font-mono bg-muted/80 px-2 py-0.5 rounded text-[11px] font-medium text-slate-700 dark:text-slate-300">
                          {product.code || `v${product.version}`}
                        </span>
                        <span>·</span>
                        <span>Version {product.version}</span>
                      </div>
                      {hasMissingSetup && (
                        <div className="mt-1 flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400 font-medium bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded-md w-fit border border-amber-200 dark:border-amber-800">
                          <AlertTriangle className="size-3.5 shrink-0" />
                          <span>Setup needed: {product.readiness.missing[0]}</span>
                        </div>
                      )}
                      {product.unavailableReason && !hasMissingSetup && (
                        <p className="mt-1 text-xs text-muted-foreground italic">
                          {product.unavailableReason}
                        </p>
                      )}
                    </div>
                  </td>

                  {/* Type & Mode */}
                  <td className="px-4 py-4 align-top">
                    <div className="space-y-1">
                      <span className="inline-flex items-center rounded-md bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 border border-blue-200/70">
                        {product.productFamily === "FLEXI"
                          ? "Scheduled Flexi"
                          : product.productFamily === "RIDE_PACK"
                          ? "Flexible Ride Pack"
                          : "Paid-ride catalogue"}
                      </span>
                      <p className="text-xs text-muted-foreground">
                        {product.journeyMode === "ROUND_TRIP" ? "Both directions (Return)" : "One way"}
                      </p>
                    </div>
                  </td>

                  {/* Rides & Validity */}
                  <td className="px-4 py-4 align-top">
                    <div className="space-y-1">
                      <p className="font-semibold text-foreground">
                        {product.creditCap} Included Rides
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {product.productFamily === "FLEXI"
                          ? `${product.operatingDateCount || "Dynamic"} dates (Calendar)`
                          : `${product.validityDays} calendar days`}
                      </p>
                    </div>
                  </td>

                  {/* Price */}
                  <td className="px-4 py-4 align-top">
                    <div className="space-y-0.5">
                      <p className="font-bold text-base text-foreground tracking-tight">
                        {amount != null ? money(amount) : prices.length ? `${prices.length} rates` : "Price needed"}
                      </p>
                      {amount != null && quotedPrice == null && (
                        <p className="text-[11px] text-muted-foreground">Configured total</p>
                      )}
                    </div>
                  </td>

                  {/* Coverage */}
                  <td className="px-4 py-4 align-top">
                    <div className="space-y-1">
                      <span className="inline-flex capitalize text-xs font-medium text-slate-700 dark:text-slate-300">
                        {String(product.scope?.type || "All routes").toLowerCase().replaceAll("_", " ")}
                      </span>
                      {product.scope?.cityId && (
                        <p className="text-xs text-muted-foreground">City: {product.scope.cityId}</p>
                      )}
                    </div>
                  </td>

                  {/* Status */}
                  <td className="px-4 py-4 align-top text-center">
                    <StatusBadge value={product.status} />
                  </td>

                  {/* Actions */}
                  <td className="px-4 py-4 align-top text-center">
                    <label className="flex min-h-11 cursor-pointer items-center justify-center gap-2 whitespace-nowrap text-sm">
                      <Switch checked={onSale} disabled={loading || !canPublish || !canToggle}
                        aria-label={`${product.name} new sales`}
                        onCheckedChange={() => onSalesAction(product, onSale ? 'pause' : 'resume')} />
                      <span>{onSale ? 'On' : 'Off'}</span>
                    </label>
                    {isDraft && <p className="text-xs text-muted-foreground">Publish first</p>}
                    {canToggle && <p className="mt-1 text-xs text-muted-foreground">{product.saleUntil ? `Sale ends ${dateLabel(product.saleUntil)} IST` : 'No sale expiry'}</p>}
                  </td>
                  <td className="px-5 py-4 align-top text-right">
                    <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      size="sm"
                      variant={isDraft && canEdit ? "default" : "outline"}
                      className={
                        isDraft && canEdit
                          ? "bg-[#003152] hover:bg-[#00253e] text-white shadow-xs font-medium"
                          : "border-slate-200 hover:bg-slate-100 font-medium"
                      }
                      disabled={loading}
                      onClick={() => onEdit(product)}
                    >
                      {isDraft && canEdit ? "Continue draft setup" : "Manage & actions"}
                    </Button>
                    {canPublish && canToggle && <Button size="sm" variant="outline" disabled={loading}
                      onClick={() => onSaleExpiry(product)}>Sale expiry</Button>}
                    {canPublish && <Button size="sm" variant="outline" className="text-destructive hover:text-destructive"
                      disabled={loading} onClick={() => onSalesAction(product, 'delete')}>Delete</Button>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

