import { useCallback, useEffect, useRef, useState } from 'react';
export function useDebounced(value, delay = 300) {
  const [result, setResult] = useState(value);
  useEffect(() => { const timer = setTimeout(() => setResult(value), delay); return () => clearTimeout(timer); }, [value, delay]);
  return result;
}
export function useCampaignData(load, dependencies = [], poll = 0, enabled = true) {
  const [data, setData] = useState(null), [loading, setLoading] = useState(true), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  const latest = useRef(load); latest.current = load;
  useEffect(() => {
    let active = true, running = false;
    if (!enabled) { setLoading(false); return () => { active = false; }; }
    const run = async (initial = false) => {
      if (running || (!initial && document.hidden)) return;
      running = true;
      if (initial) setLoading(true);
      try { const result = await latest.current(); if (active) { setData(result.data); setError(''); } }
      catch (cause) { if (active) setError(cause.message || 'Could not load campaigns. Please try again.'); }
      finally { running = false; if (active) setLoading(false); }
    };
    void run(true);
    const timer = poll ? setInterval(() => void run(), poll) : null;
    return () => { active = false; clearInterval(timer); };
  }, [...dependencies, revision, poll, enabled]);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  return { data, loading, error, reload };
}
