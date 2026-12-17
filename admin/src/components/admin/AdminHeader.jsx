import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LEVEL_LABEL, useAuth } from '../../lib/auth';
import { initials } from '../../lib/format';
import { trailFor } from '../../lib/nav';
import { IconBell, IconLogout, IconMenu, IconChevron, IconAdminTeam } from '../icons';

/**
 * The top bar: where you are on the left, who you are on the right.
 *
 * ── On "Admin Name" ─────────────────────────────────────────────────────────
 *
 * The specification sketched this as `Admin Name / Super Admin`. There is no
 * name. The `User` model has no name field, and an admin account carries neither
 * a `CreatorProfile` nor a `BrandProfile`, so there is nothing to read one from.
 *
 * Rather than print "Admin Name" — which would be a fabricated identity on the
 * one screen where knowing who is signed in matters — this shows the email
 * address, which is the identity an admin actually has and the one they signed in
 * with. The avatar is its initials. If admin accounts should carry display names
 * that is a schema addition and a product decision, not something to invent here.
 *
 * ── The bell has no count ───────────────────────────────────────────────────
 *
 * A badge showing "3" would be a made-up number in the app's chrome, outside the
 * sample-data banner that covers the dashboard's panels — which is the exact
 * shape of presenting fake data as real. It is a link to the notifications
 * section until there is something real to count.
 */
export default function AdminHeader({ onOpenNav }) {
  const { admin, signOut } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const [menuOpen, setMenuOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const menuRef = useRef(null);

  /* Escape closes the menu, and a click anywhere outside it does too. */
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setMenuOpen(false); };
    const onClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [menuOpen]);

  /* The menu closes on navigation — an open dropdown over a new page is a bug. */
  useEffect(() => { setMenuOpen(false); }, [pathname]);

  async function handleLogout() {
    setLeaving(true);
    await signOut();
    navigate('/admin/login', { replace: true });
  }

  const trail = trailFor(pathname);
  const here = trail[trail.length - 1];
  const context = trail.slice(0, -1);
  const email = admin?.email ?? '';

  return (
    <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-line">
      <div className="flex items-center gap-3 px-4 sm:px-6 h-16">
        <button
          type="button"
          onClick={onOpenNav}
          aria-label="Open navigation"
          className="lg:hidden -ml-2 p-2 text-ink-soft hover:text-ink rounded-xl2"
        >
          <IconMenu />
        </button>

        {/* ── Where you are ─────────────────────────────────────────────── */}
        <div className="min-w-0">
          {context.length > 0 && (
            <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[11.5px] text-muted">
              {context.map((node) => (
                <span key={node.path} className="flex items-center gap-1 min-w-0">
                  <Link to={node.path} className="hover:text-ink-soft transition-colors truncate">{node.label}</Link>
                  <IconChevron className="w-3 h-3 shrink-0" />
                </span>
              ))}
            </nav>
          )}
          <h1 className="font-display font-bold text-[15px] text-ink tracking-tight truncate">
            {here?.label ?? 'Admin'}
          </h1>
        </div>

        {/* ── Who you are ───────────────────────────────────────────────── */}
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <Link
            to="/admin/notifications"
            aria-label="Notifications"
            aria-current={pathname === '/admin/notifications' ? 'page' : undefined}
            className="p-2 rounded-xl2 text-ink-soft transition-colors
                       hover:bg-lilac hover:text-ink
                       aria-[current=page]:bg-brand-50 aria-[current=page]:text-brand-700"
          >
            <IconBell />
          </Link>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className="flex items-center gap-2 rounded-xl2 pl-1.5 pr-2 py-1.5
                         transition-colors hover:bg-lilac"
            >
              <span
                aria-hidden="true"
                className="grid place-items-center w-8 h-8 shrink-0 rounded-full
                           bg-brand-grad text-white font-display font-bold text-[12px]"
              >
                {initials(email)}
              </span>
              <span className="hidden sm:block text-left leading-tight min-w-0">
                <span className="block text-[12.5px] font-semibold text-ink truncate max-w-[13rem]">
                  {email || '—'}
                </span>
                <span className="block text-[11px] text-muted">
                  {LEVEL_LABEL[admin?.adminLevel] ?? 'Admin'}
                </span>
              </span>
              <IconChevron
                className={`hidden sm:block w-3.5 h-3.5 text-muted transition-transform duration-200 ${
                  menuOpen ? 'rotate-90' : ''}`}
              />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-64 rounded-xl2 border border-line
                           bg-white shadow-pop py-1.5 z-30"
              >
                <div className="px-3.5 py-2 border-b border-line">
                  <p className="text-[12.5px] font-semibold text-ink break-all">
                    {email || '—'}
                  </p>
                  <p className="mt-1 flex items-center gap-1.5">
                    <span className="admin-badge admin-badge-brand">
                      {LEVEL_LABEL[admin?.adminLevel] ?? 'Admin'}
                    </span>
                    {/*
                      The stored value beside the label, so an operator reading a
                      refusal in a log recognises the same word the database holds.
                    */}
                    {admin?.adminLevel && (
                      <span className="text-[11px] text-muted font-mono">
                        {admin.adminLevel}
                      </span>
                    )}
                  </p>
                </div>

                <Link
                  to="/admin/profile"
                  role="menuitem"
                  className="flex items-center gap-2 px-3.5 py-2 text-[13px] text-ink-soft
                             hover:bg-lilac hover:text-ink transition-colors"
                >
                  <IconAdminTeam className="w-4 h-4" />
                  My account
                </Link>
                {admin?.adminLevel === 'super' && (
                  <Link
                    to="/admin/admin-management"
                    role="menuitem"
                    className="flex items-center gap-2 px-3.5 py-2 text-[13px] text-ink-soft
                               hover:bg-lilac hover:text-ink transition-colors"
                  >
                    <IconAdminTeam className="w-4 h-4" />
                    Admin Team
                  </Link>
                )}

                <button
                  type="button"
                  role="menuitem"
                  onClick={handleLogout}
                  disabled={leaving}
                  className="w-full flex items-center gap-2 px-3.5 py-2 text-[13px]
                             text-rose-700 hover:bg-rose-50 transition-colors
                             disabled:opacity-60"
                >
                  <IconLogout className="w-4 h-4" />
                  {leaving ? 'Signing out…' : 'Log out'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}