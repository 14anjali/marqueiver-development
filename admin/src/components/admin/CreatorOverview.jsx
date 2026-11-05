import OverviewSection from './OverviewSection';
import { IconCreator } from '../icons';

/**
 * The creator side of the platform, summarised.
 *
 * A thin wrapper: everything structural lives in `OverviewSection`, which this
 * and `BrandOverview` both use so the pair cannot drift apart in weight — the two
 * sides of a marketplace should carry equal importance on the operator's first
 * screen, and that is a property of them sharing a component rather than of two
 * files happening to agree.
 *
 * What it adds is the labelling and the destination, which is the part that is
 * actually different.
 */
export default function CreatorOverview({ data, loading, error }) {
  return (
    <OverviewSection
      title="Creator Overview"
      subtitle="Accounts, verification and this month's intake."
      icon={IconCreator}
      rows={data?.rows ?? []}
      loading={loading}
      error={error}
      cta={{ label: 'View Creators', to: '/admin/users/creators' }}
    />
  );
}
