import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Panel, RecordSummary, StatusBadge } from "./RidePlanShared";
import { money } from "./ridePlanAdapters";
import { RemoteSelect } from "./RemoteSelect";

export const readinessSection = (message) => /price|tax|priorit/i.test(message) ? 2 : /polic/i.test(message) ? 3 : /coverage|route|city|scope|timezone|activat|renew|holiday|allowance/i.test(message) ? 1 : 0;
export function ProductReview({ draft, record, preview, onSection, context, onContext }) {
  const [routeId, setRouteId] = useState(context.routeId || '');
  const cap = draft.productFamily === 'FLEXI' && draft.operatingDateCount ? Number(draft.operatingDateCount) * (draft.journeyMode === 'ROUND_TRIP' ? 2 : 1) : draft.creditCap;
  const product = preview?.product || record;
  return <div className="grid items-start gap-5 lg:grid-cols-2"><Panel title="Plan summary"><dl className="grid gap-4 text-sm sm:grid-cols-2">
    {Object.entries({ 'Plan name': draft.name || 'Untitled plan', 'Plan type': draft.productFamily === 'FLEXI' ? 'Scheduled Flexi Pass' : 'Flexible Ride Pack', 'Included rides': cap || 'Not set', 'Travel': draft.journeyMode === 'ROUND_TRIP' ? 'Both directions' : 'One way', 'Validity': draft.productFamily === 'FLEXI' ? 'Actual reviewed calendar determines purchased expiry' : `${draft.validityDays} calendar days from activation`, 'Total price': product?.price ? money(product.price.amountPaise) : 'See saved price configurations', 'Cancellation option': draft.productFamily === 'FLEXI' ? draft.refundable ? 'Refundable' : 'Super Saver' : 'Credit restoration + separate applicable fee', 'Linked policies': draft.policyIds.length }).map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 font-medium break-words">{value}</dd></div>)}
  </dl>{record && <div className="mt-4 flex gap-3 text-xs"><StatusBadge value={record.status} /><span className="self-center text-muted-foreground">Version {record.version}</span></div>}</Panel>
    <Panel title="Preview purchase context"><p className="mb-4 text-sm text-muted-foreground">Choose a real eligible location/service context when prices are restricted. This preview does not create a purchase or reserve seats.</p>
      <div className="space-y-4"><RemoteSelect type="cities" label="Preview city" value={context.cityId || ''} onChange={(cityId) => onContext({ ...context, cityId })} help="Used only for price selection in this read-only preview. It does not broaden product coverage." />
        <RemoteSelect type="routes" label="Preview route" value={routeId} onChange={(next) => { setRouteId(next); onContext({ ...context, routeId: next, pickupStopKey: '', dropStopKey: '' }); }} help="Select a route covered by the configured product and price. The backend derives its configured city/category." />
        {routeId && <><RemoteSelect type="stops" params={{ routeId }} label="Preview pickup" value={context.pickupStopKey || ''} onChange={(pickupStopKey) => onContext({ ...context, pickupStopKey })} help="Required to match a stop-pair price. Choose a pickup before the drop." /><RemoteSelect type="stops" params={{ routeId }} label="Preview drop" value={context.dropStopKey || ''} onChange={(dropStopKey) => onContext({ ...context, dropStopKey })} help="Choose the matching stop-pair drop for contextual price preview." /></>}
      </div></Panel>
    <div className="lg:col-span-2"><Panel title={preview ? preview.ready ? 'Configuration ready to publish' : 'Configuration still needed' : 'Run a fresh readiness preview'}>
      {!preview ? <p className="text-sm text-muted-foreground">Save changed plan details and prices, then request the server preview. Publication and passenger sales readiness are separate checks.</p> : <><ul className="space-y-2">{(preview.missing || []).map((message, i) => <li key={i}><Button variant="ghost" type="button" className="h-auto whitespace-normal text-left text-destructive" onClick={() => onSection(readinessSection(message))}>{message} → Review section</Button></li>)}</ul>{preview.ready && <p className="text-sm">Saved configuration passed the publication preview. Passenger checkout still requires configured sales, driver, payment and jobs capabilities.</p>}<details className="mt-4"><summary className="cursor-pointer text-xs text-muted-foreground">Additional preview details</summary><RecordSummary value={preview} /></details></>}
    </Panel></div>
  </div>;
}
