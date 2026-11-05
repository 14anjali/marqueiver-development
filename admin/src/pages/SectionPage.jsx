import { Link, useLocation } from 'react-router-dom';
import { nodeAt } from '../lib/nav';
import { IconArrowRight } from '../components/icons';

/**
 * The landing page for a navigation group.
 *
 * ── Why a group needs a page at all ─────────────────────────────────────────
 *
 * `/admin/finance` is a real URL — it is in the list of routes to test, it is what
 * someone gets by trimming a path in the address bar, and it is where the sidebar
 * chevron suggests something lives. Left unrouted it would fall through to the
 * catch-all and bounce to the login screen, which reads as a lost session.
 *
 * So it lists what the group contains. Built from the same tree as the sidebar,
 * so it cannot fall out of step with it — and so a section added later needs no
 * edit here.
 */
export default function SectionPage() {
  const { pathname } = useLocation();
  const node = nodeAt(pathname);
  const children = node?.children ?? [];

  return (
    <div className="max-w-3xl">
      <header>
        <h1 className="font-display font-extrabold text-display-sm tracking-tight text-ink">
          {node?.label ?? 'Section'}
        </h1>
        {node?.blurb && (
          <p className="mt-2 text-[14.5px] text-muted leading-relaxed">{node.blurb}</p>
        )}
      </header>

      <ul className="mt-6 grid gap-3 sm:grid-cols-2">
        {children.map((child) => {
          const Icon = child.icon;
          return (
            <li key={child.path}>
              <Link
                to={child.path}
                className="admin-surface p-4 flex items-center gap-3 group transition
                           hover:border-brand-200 hover:shadow-cardhover"
              >
                <span className="grid place-items-center w-9 h-9 shrink-0 rounded-xl2
                                 bg-brand-50 text-brand-700"
                >
                  <Icon className="w-[18px] h-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-semibold text-ink truncate">
                    {child.label}
                  </span>
                  <span className="block text-[12px] text-muted">Coming soon</span>
                </span>
                <IconArrowRight className="w-4 h-4 text-muted shrink-0 transition-transform
                                           duration-150 group-hover:translate-x-0.5"
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
