export function routeStopSearchGroups(routes = []) {
  const groups = new Map();
  for (const route of routes) {
    for (const point of [route.source, ...(route.stops || []), route.destination].filter(Boolean)) {
      const id = String(point.stopGroupId || point.stopKey || "").trim();
      if (!id || groups.has(id)) continue;
      const label = String(point.displayStopName || point.stopName || point.name || "").trim();
      if (label) groups.set(id, { id, label, city: point.city || "", routeName: route.routeName || "" });
    }
  }
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label) || a.city.localeCompare(b.city));
}
