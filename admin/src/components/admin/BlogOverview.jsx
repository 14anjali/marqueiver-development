import OverviewSection from './OverviewSection';
import { IconBlog } from '../icons';

/**
 * Published content, summarised.
 *
 * The smallest of the three overview cards and the last thing on the page, which
 * matches what it is: the blog is content work, not platform operations, so it
 * sits below the things an operator came here to act on.
 *
 * ── Where the link goes ─────────────────────────────────────────────────────
 *
 * `/admin/blogs`, as specified for this card — which redirects to the canonical
 * `/admin/platform-management/blog` where the sidebar puts it. One screen, two
 * addresses, rather than two screens. See `lib/nav.js`.
 */
export default function BlogOverview({ data, loading, error }) {
  return (
    <OverviewSection
      title="Blog Overview"
      subtitle="Articles on the public site."
      icon={IconBlog}
      rows={data?.rows ?? []}
      loading={loading}
      error={error}
      cta={{ label: 'Manage Blogs', to: '/admin/blogs' }}
    />
  );
}
