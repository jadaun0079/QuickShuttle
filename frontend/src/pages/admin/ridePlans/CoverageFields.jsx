import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Choice, Toggle } from "./RidePlanShared";
import { RemoteSelect } from "./RemoteSelect";

const types = [{ value: "ALL_ELIGIBLE", label: "All eligible services" }, { value: "CITY", label: "Selected cities" }, { value: "ROUTE_SET", label: "Selected routes" }, { value: "CORRIDOR_PAIR", label: "Selected corridor routes" }, { value: "STOP_PAIR", label: "Selected pickup / drop pairs" }];
export const coverageError = (scope = {}) => scope.type === "CITY" && !scope.cityIds?.length ? "Select at least one city." : ['ROUTE_SET', 'CORRIDOR_PAIR'].includes(scope.type) && !scope.routeIds?.length ? "Select at least one route." : scope.type === 'STOP_PAIR' && (!scope.stopPairs?.length || scope.stopPairs.some((pair) => !pair.routeId || !pair.pickupStopKey || !pair.dropStopKey || pair.pickupStopKey === pair.dropStopKey)) ? "Choose a route and different ordered pickup/drop stops for every pair." : "";

function StopPair({ pair, onChange, disabled }) {
  const [routes, setRoutes] = useState(new Map());
  const stops = routes.get(String(pair.routeId))?.stops || [], pickup = stops.findIndex((stop) => stop.value === pair.pickupStopKey), drop = stops.findIndex((stop) => stop.value === pair.dropStopKey);
  const reversed = pickup >= 0 && drop >= 0 && pickup >= drop;
  return <div className="space-y-3"><RemoteSelect type="routes" label="Route" value={pair.routeId} onOptions={setRoutes} onChange={(routeId) => onChange({ ...pair, routeId, pickupStopKey: "", dropStopKey: "" })} disabled={disabled} required help="Choose the actual route. Stops come from this route in travel order. Include its reverse route separately when needed." />
    {pair.routeId && <div className="grid gap-3 sm:grid-cols-2"><RemoteSelect key={`${pair.routeId}-pickup`} type="stops" params={{ routeId: pair.routeId }} label="Pickup stop" value={pair.pickupStopKey} onChange={(pickupStopKey) => onChange({ ...pair, pickupStopKey })} disabled={disabled} required help="The stable pickup stop on the selected route. Choose a stop before the drop in travel order." />
      <RemoteSelect key={`${pair.routeId}-drop`} type="stops" params={{ routeId: pair.routeId }} label="Drop stop" value={pair.dropStopKey} onChange={(dropStopKey) => onChange({ ...pair, dropStopKey })} disabled={disabled} required error={reversed ? "Drop must follow pickup in this route's travel order." : ""} help="Choose a stop after pickup. Return travel requires a separate reverse route/stop-pair selection." /></div>}
  </div>;
}

export function CoverageFields({ value = {}, onChange, disabled, error }) {
  const set = (key, next) => onChange({ ...value, [key]: next });
  return <div className="space-y-4"><Choice label="Coverage" value={value.type || "ALL_ELIGIBLE"} options={types} onChange={(type) => set("type", type)} disabled={disabled} required error={error} help="Choose where this plan/price is valid. All eligible services still require route and service eligibility. Product and price coverage both restrict redemption." />
    {value.type === 'CITY' && <RemoteSelect type="cities" label="Cities" value={value.cityIds || []} multiple onChange={(next) => set("cityIds", next)} required disabled={disabled} help="Select configured service cities by name. Existing city identifiers are preserved internally." />}
    {['ROUTE_SET', 'CORRIDOR_PAIR'].includes(value.type) && <RemoteSelect type="routes" label="Routes" value={value.routeIds || []} multiple onChange={(next) => set("routeIds", next)} required disabled={disabled} help="Select each intended route, including its reverse service route when both directions are covered. A corridor does not discover reverse routes automatically." />}
    {value.type === 'STOP_PAIR' && <div className="space-y-4">{(value.stopPairs || []).map((pair, index) => <div key={index} className="space-y-3 rounded-lg border p-3"><StopPair pair={pair} disabled={disabled} onChange={(next) => set('stopPairs', value.stopPairs.map((old, i) => i === index ? next : old))} />{!disabled && <Button type="button" size="sm" variant="ghost" onClick={() => set('stopPairs', value.stopPairs.filter((_, i) => i !== index))}>Remove stop pair {index + 1}</Button>}</div>)}{!disabled && <Button type="button" variant="outline" onClick={() => set('stopPairs', [...(value.stopPairs || []), { routeId: '', pickupStopKey: '', dropStopKey: '' }])}>Add pickup / drop pair</Button>}</div>}
    <Toggle label="Allow return-direction services" checked={value.includeReverse !== false} onChange={(next) => set('includeReverse', next)} disabled={disabled} help="Permits eligible return directions. It does not add missing reverse routes or stop pairs to the selected coverage." />
    <details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Service exclusions (optional)</summary><div className="mt-4 grid gap-4 lg:grid-cols-2"><RemoteSelect type="routes" label="Excluded routes" value={value.excludedRouteIds || []} multiple onChange={(next) => set('excludedRouteIds', next)} disabled={disabled} help="These routes are excluded even if the broader coverage includes them." /><RemoteSelect type="categories" label="Excluded categories" value={value.excludedCategories || []} multiple onChange={(next) => set('excludedCategories', next)} disabled={disabled} help="Exclude configured service categories. Exclusions take priority over inclusion." /></div></details>
  </div>;
}
