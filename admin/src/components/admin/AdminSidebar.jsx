import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { NAV, groupFor, visibleTo } from '../../lib/nav';
import { useAuth } from '../../lib/auth';
import { IconChevron, IconClose } from '../icons';

/**
 * The navigation.
 *
 * ── One list, two presentations ──────────────────────────────────────────────
 *
 * Fixed rail from `lg` up, a drawer below it. Both render the same component with
 * the same tree — a second mobile nav is a second place for a route to go
 * missing. The only difference is the chrome around it and a close button.
 *
 * ── Which group is open ─────────────────────────────────────────────────────
 *
 * A group containing the current route starts expanded, and stays expanded while
 * you are inside it: collapsing the section you are looking at hides where you
 * are. Beyond that it is yours — `open` is state, so a group you opened to look
 * at stays open even though you have not navigated into it.
 *
 * Groups are `<button aria-expanded>` and the panel is plain markup, so a screen
 * reader is told it is a disclosure and a keyboard gets it for free. The group's
 * own landing page is reachable from the section page it expands into, rather
 * than by making the same control both a link and a toggle — one control, one
 * action.
 */
export default function AdminSidebar({ onNavigate, onClose }) {
  const { pathname } = useLocation();
  const { admin } = useAuth();
  const items = NAV.filter((i) => visibleTo(i, admin?.adminLevel));

  /*
    Which group the current route forces open. `groupFor` rather than `parentOf`,
    so landing on a group's own landing page opens it too — arriving at
    `/admin/finance` with Finance collapsed hides exactly the links that page is
    there to offer.
  */
  const forced = useMemo(() => {
    const group = groupFor(pathname);
    return group ? [group.path] : [];
  }, [pathname]);

  const [open, setOpen] = useState(forced);

  /* Navigating into a group opens it; it does not close anything you opened. */
  useEffect(() => {
    setOpen((prev) => [...new Set([...prev, ...forced])]);
  }, [forced]);

  const toggle = (path) =>
    setOpen((prev) => (prev.includes(path)
      ? prev.filter((p) => p !== path)
      : [...prev, path]));

  return (
    <div className="flex h-full flex-col bg-white">
      {/* ── Branding ───────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-2 px-5 h-16 shrink-0 border-b border-line">
        <Link
          to="/admin/dashboard"
          onClick={onNavigate}
          className="block leading-none"
        >
          <span className="block font-display font-extrabold text-[15px] tracking-[0.14em] uppercase">
            <span className="admin-wordmark">Marqueiver</span>
          </span>
          <span className="block text-[11px] font-semibold text-muted mt-1">
            Admin Panel
          </span>
        </Link>

        {/* Only in the drawer. The rail has nothing to close. */}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="lg:hidden -mr-2 p-2 text-muted hover:text-ink rounded-xl2"
          >
            <IconClose />
          </button>
        )}
      </div>

      {/* ── Items ──────────────────────────────────────────────────────── */}
      <nav
        aria-label="Admin sections"
        className="admin-scroll flex-1 overflow-y-auto px-3 py-4 space-y-0.5"
      >
        {items.map((item) => {
          const Icon = item.icon;

          if (!item.children) {
            return (
              <Link
                key={item.path}
                to={item.path}
                onClick={onNavigate}
                aria-current={pathname === item.path ? 'page' : undefined}
                className="admin-nav-item"
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          }

          const expanded = open.includes(item.path);
          /*
            A group reads as current when the route is the group's own landing
            page or anything inside it — otherwise a child route would leave the
            whole section looking unvisited.
          */
          const inside = pathname === item.path
            || item.children.some((c) => c.path === pathname);

          return (
            <div key={item.path}>
              <button
                type="button"
                onClick={() => toggle(item.path)}
                aria-expanded={expanded}
                className={`admin-nav-item w-full text-left ${
                  inside && !expanded ? 'text-brand-700 font-semibold' : ''}`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span className="truncate flex-1">{item.label}</span>
                <IconChevron
                  className={`w-4 h-4 shrink-0 text-muted transition-transform duration-200 ${
                    expanded ? 'rotate-90' : ''}`}
                />
              </button>

              {expanded && (
                <div className="mt-0.5 space-y-0.5">
                  {/*
                    The group's own overview, named for what it is. Without it the
                    parent URL would be reachable only by typing it.
                  */}
                  <Link
                    to={item.path}
                    onClick={onNavigate}
                    aria-current={pathname === item.path ? 'page' : undefined}
                    className="admin-nav-child"
                  >
                    <span className="truncate">Overview</span>
                  </Link>

                  {item.children.map((child) => (
                    <Link
                      key={child.path}
                      to={child.path}
                      onClick={onNavigate}
                      aria-current={pathname === child.path ? 'page' : undefined}
                      className="admin-nav-child"
                    >
                      <span className="truncate">{child.label}</span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/*
        The environment, stated. An operator with staging and production open in
        two tabs needs to know which one they are about to act in, and the tab
        title is not where they will look.
      */}
      <div className="shrink-0 border-t border-line px-5 py-3">
        <p className="text-[11px] text-muted leading-relaxed">
          Marqueiver Admin
          <span className="mx-1.5 text-line">•</span>
          <span className="admin-tnum">v1</span>
        </p>
      </div>
    </div>
  );
}