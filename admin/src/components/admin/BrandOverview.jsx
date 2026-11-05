import OverviewSection from './OverviewSection';
import { IconBrand } from '../icons';

/**
 * The brand side of the platform, summarised.
 *
 * Deliberately identical in structure to `CreatorOverview` — same component, same
 * rows, same CTA shape. See that file for why.
 */
export default function BrandOverview({ data, loading, error }) {
  return (
    <OverviewSection
      title="Brand Overview"
      subtitle="Accounts, verification and this month's intake."
      icon={IconBrand}
      rows={data?.rows ?? []}
      loading={loading}
      error={error}
      cta={{ label: 'View Brands', to: '/admin/users/brands' }}
    />
  );
}
