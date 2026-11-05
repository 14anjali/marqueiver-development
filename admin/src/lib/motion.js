import { useEffect, useState } from 'react';

/**
 * Does this person want motion?
 *
 * Read as a hook rather than a module constant because the OS setting can change
 * while the app is open, and because a module-level `matchMedia` read would run
 * at import time in a test or any non-browser context.
 *
 * Mirrors the hook in `frontend/src/lib/motion.js`. Only this one function is
 * copied — the public app's shared curves and durations belong to surfaces the
 * admin panel does not have.
 */
export function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e) => setReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}
