import { useEffect, useState } from "react";
import { ridePlansApi } from "@/lib/api";
import { hasPermission } from "./ridePlanAdapters";

export function useRidePlanAccess() {
  const [state, setState] = useState({ loading: true, permissions: [], capabilities: {}, error: null });
  useEffect(() => {
    let active = true;
    ridePlansApi.capabilities().then((response) => { if (active) setState({ loading: false, permissions: response.data?.permissions || [], capabilities: response.data?.capabilities || {}, error: null }); })
      .catch((error) => { if (active) setState({ loading: false, permissions: [], capabilities: {}, error }); });
    return () => { active = false; };
  }, []);
  return { ...state, can: (permission) => hasPermission(state.permissions, permission) };
}
