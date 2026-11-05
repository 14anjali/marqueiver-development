import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import AdminSidebar from './AdminSidebar';
import AdminHeader from './AdminHeader';

/**
 * The shell every admin page sits in.
 *
 * ── Why the rail is `fixed` and the content has a margin ─────────────────────
 *
 * The alternative — a flex row with an `overflow-y-auto` column — gives the main
 * area its own scroll context, and then the page scrolls inside a box instead of
 * as a page. Which breaks the browser's own scroll restoration, breaks
 * scroll-to-anchor, and on iOS breaks the address bar collapsing. So the document
 * scrolls, the rail is fixed beside it, and the header is `sticky` within the
 * normal flow.
 *
 * ── The drawer ──────────────────────────────────────────────────────────────
 *
 * Below `lg` the rail becomes an overlay drawer. Three things make it behave:
 * Escape closes it, the body does not scroll behind it, and it closes on
 * navigation — otherwise tapping a link leaves the drawer covering the page it
 * just opened.
 *
 * `min-w-0` on the content column is not cosmetic. A flex/grid child defaults to
 * `min-width: auto`, so one wide element — a chart, a long email, a table —
 * widens the column past the viewport and the whole page scrolls sideways. That
 * one class is what holds the "no horizontal overflow" requirement.
 */
export default function AdminLayout({ children }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => { setDrawerOpen(false); }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setDrawerOpen(false); };
    document.addEventListener('keydown', onKey);
    /* Nothing behind the overlay should move while it is open. */
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [drawerOpen]);

  return (
    <div className="min-h-dvh bg-bg">
      {/* Keyboard users should not have to walk the whole rail to reach the page. */}
      <a
        href="#admin-main"
        className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:top-3 focus:left-3
                   focus:rounded-xl2 focus:bg-white focus:px-4 focus:py-2
                   focus:text-[13px] focus:font-semibold focus:shadow-pop"
      >
        Skip to content
      </a>

      {/* ── Fixed rail, lg and up ─────────────────────────────────────────── */}
      <aside className="hidden lg:block fixed inset-y-0 left-0 w-[16.5rem] border-r border-line z-30">
        <AdminSidebar />
      </aside>

      {/* ── Drawer, below lg ──────────────────────────────────────────────── */}
      {drawerOpen && (
        <div className="lg:hidden fixed inset-0 z-40">
          <div
            className="absolute inset-0 bg-ink/40 backdrop-blur-[1px]"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="absolute inset-y-0 left-0 w-[17rem] max-w-[85vw] shadow-lifted"
          >
            <AdminSidebar
              onNavigate={() => setDrawerOpen(false)}
              onClose={() => setDrawerOpen(false)}
            />
          </div>
        </div>
      )}

      <div className="lg:pl-[16.5rem] min-w-0">
        <AdminHeader onOpenNav={() => setDrawerOpen(true)} />
        <main id="admin-main" className="px-4 sm:px-6 py-6 sm:py-8 min-w-0">
          <div className="mx-auto w-full max-w-[82rem] min-w-0">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
