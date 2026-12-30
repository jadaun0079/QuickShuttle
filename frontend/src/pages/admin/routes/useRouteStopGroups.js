import { useCallback, useEffect, useMemo, useState } from "react";
import { adminApi } from "@/lib/api";
import { routeStopSearchGroups } from "./stopSearchGroups";
import { savedRouteStops } from "./routeStopEditing";

export function useRouteStopGroups() {
  const [routes, setRoutes] = useState([]), [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    const load = async () => {
      try {
        const response = await adminApi.getAllRoutes();
        if (!response.success || !Array.isArray(response.data)) throw new Error(response.message || "Search locations could not be loaded.");
        if (active) { setRoutes(response.data); setError(""); }
      } catch (cause) { if (active) setError(cause.message || "Search locations could not be loaded."); }
      finally { if (active) setLoading(false); }
    };
    void load();
    return () => { active = false; };
  }, [revision]);
  const groups = useMemo(() => routeStopSearchGroups(routes), [routes]);
  const savedStops = useMemo(() => savedRouteStops(routes), [routes]);
  const retry = useCallback(() => setRevision((value) => value + 1), []);
  return useMemo(() => ({ groups, savedStops, loading, error, retry }), [groups, savedStops, loading, error, retry]);
}
