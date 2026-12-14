import { useCallback, useEffect, useState } from 'react';

/** Load once, with loading / error / reload — so every screen handles all three. */
export function useAsync(fn, deps = []) {
  const [state, setState] = useState({ loading: true, error: null, data: null });
  const run = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try { setState({ loading: false, error: null, data: await fn() }); }
    catch (e) { setState({ loading: false, error: e, data: null }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { run(); }, [run]);
  return { ...state, reload: run };
}