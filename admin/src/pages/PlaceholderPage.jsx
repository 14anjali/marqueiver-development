import { useLocation } from 'react-router-dom';
import { nodeAt, parentOf } from '../lib/nav';

/**
 * A section that has a route and a place in the navigation, but no screen yet.
 *
 * ── Why this is honest rather than encouraging ───────────────────────────────
 *
 * It says the screen is not built. It does not show a table of sample rows, an
 * empty state implying there is simply no data, or controls that do nothing — all
 * of which would read as a working page that the platform has nothing to put in,
 * which is a different and false claim. An operator who lands here should know
 * immediately that the answer is "not yet", not go looking for a filter that
 * would reveal the records.
 *
 * ── One component for every section ─────────────────────────────────────────
 *
 * The title comes from the navigation tree via the current path, so adding a
 * section is one entry in `lib/nav.js` and one route — there is no per-section
 * placeholder file to write, and none to delete when the real screen lands.
 * Replacing one is pointing its route at a real component.
 */
export default function PlaceholderPage() {
  const { pathname } = useLocation();
  const node = nodeAt(pathname);
  const parent = parentOf(pathname);

  return (
    <div className="max-w-2xl">
      <header>
        <h1 className="font-display font-extrabold text-display-sm tracking-tight text-ink">
          {node?.label ?? 'Section'}
        </h1>
        <p className="mt-2 text-[14.5px] text-muted leading-relaxed">
          {parent
            ? `Part of ${parent.label}. This screen has not been built yet.`
            : 'This screen has not been built yet.'}
        </p>
      </header>

      <div className="admin-surface mt-6 px-6 py-10 text-center">
        <span className="admin-badge admin-badge-neutral">Coming soon</span>
        <p className="mt-3 text-[13.5px] text-muted leading-relaxed max-w-md mx-auto">
          The Admin Panel is being built one section at a time. This route exists so
          the navigation can be used and tested while the rest is put in place —
          nothing here reads or changes platform data.
        </p>
      </div>
    </div>
  );
}
