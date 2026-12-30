export async function verifyStopPairs(scope, lookup) {
  if (scope?.type !== 'STOP_PAIR') return;
  const pairs = scope.stopPairs || [];
  if (!pairs.length || pairs.some((pair) => !pair.routeId || !pair.pickupStopKey || !pair.dropStopKey)) throw new Error('Choose a route, pickup and drop for every stop pair.');
  const ids = [...new Set(pairs.map((pair) => String(pair.routeId)))];
  const routes = new Map();
  for (let start = 0; start < ids.length; start += 100) {
    const response = await lookup({ type: 'routes', ids: ids.slice(start, start + 100).join(','), limit: 1 });
    for (const route of [...(response.data.items || []), ...(response.data.selected || [])]) routes.set(String(route.value), route);
  }
  for (const pair of pairs) {
    const route = routes.get(String(pair.routeId)), stops = route?.stops || [];
    const pickup = stops.findIndex((stop) => String(stop.value) === pair.pickupStopKey), drop = stops.findIndex((stop) => String(stop.value) === pair.dropStopKey);
    if (!route || pickup < 0 || drop < 0) throw new Error('A saved route or stop is unavailable. Review the selected pickup/drop pair.');
    if (drop <= pickup) throw new Error(`Drop must follow pickup on ${route.label || 'the selected route'}.`);
  }
}
