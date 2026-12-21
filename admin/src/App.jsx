import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { NAV_FLAT } from './lib/nav';
import AdminLayout from './components/admin/AdminLayout';
import PlaceholderPage from './pages/PlaceholderPage';
import { AuthProvider } from './lib/auth';
import Protected from './components/Protected';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import ChangePasswordPage from './pages/ChangePasswordPage';
import AdminManagementPage from './pages/AdminManagementPage';
import AdminDetailPage from './pages/AdminDetailPage';
import RoleRequestsPage from './pages/RoleRequestsPage';
import ProfilePage from './pages/ProfilePage';
import CreatorsPage from './pages/CreatorsPage';
import CreatorDetailPage from './pages/CreatorDetailPage';
import BrandsPage from './pages/BrandsPage';
import BrandDetailPage from './pages/BrandDetailPage';
import CollaborationsPage from './pages/CollaborationsPage';
import ApplicationsPage from './pages/ApplicationsPage';
import ApplicationDetailPage from './pages/ApplicationDetailPage';
import CollaborationDetailPage from './pages/CollaborationDetailPage';
import FinancePage from './pages/FinancePage';
import TransactionsPage from './pages/TransactionsPage';
import TransactionDetailPage from './pages/TransactionDetailPage';
import PayoutsPage from './pages/PayoutsPage';
import PayoutDetailPage from './pages/PayoutDetailPage';
import RevenuePage from './pages/RevenuePage';
import DisputesPage from './pages/DisputesPage';
import DisputeDetailPage from './pages/DisputeDetailPage';
import SupportPage from './pages/SupportPage';
import SupportTicketPage from './pages/SupportTicketPage';
import CampaignsPage from './pages/CampaignsPage';
import CampaignDetailPage from './pages/CampaignDetailPage';
import VerificationsPage from './pages/VerificationsPage';
import VerificationReviewPage from './pages/VerificationReviewPage';
import UsersPage from './pages/UsersPage';
import UserDetailPage from './pages/UserDetailPage';

/** Menu paths that have a real screen. Every other menu path gets the placeholder. */
const BUILT = new Set(['/admin/dashboard', '/admin/users', '/admin/users/creators', '/admin/users/brands', '/admin/admin-management', '/admin/verifications', '/admin/campaigns', '/admin/collaborations', '/admin/finance', '/admin/finance/transactions', '/admin/finance/payouts', '/admin/finance/revenue', '/admin/support', '/admin/disputes']);

/**
 * The admin app's routes.
 *
 * Paths are `/admin/*` even though this runs on its own host, because that is
 * what was specified and because it keeps the URLs recognisable if the app is
 * ever served under a path prefix instead of a subdomain.
 *
 * There is no creator or brand route here, and no signup. Anything unknown goes
 * to the login, which then sends an already-signed-in admin on to the dashboard.
 */
export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<Navigate to="/admin/login" replace />} />
          <Route path="/admin" element={<Navigate to="/admin/login" replace />} />
          <Route path="/admin/login" element={<LoginPage />} />
          <Route
            path="/admin/change-password"
            element={<Protected allowPendingPasswordChange><ChangePasswordPage /></Protected>}
          />

          {/* Everything below shares one layout (sidebar + header) that stays mounted between pages. */}
          <Route element={<Protected><AdminLayout><Outlet /></AdminLayout></Protected>}>
            <Route path="/admin/dashboard" element={<DashboardPage />} />
            {/* Super Admin only: `allow={[]}` admits no other level. The API enforces it as well. */}
            <Route path="/admin/admin-management" element={<Protected allow={[]}><AdminManagementPage /></Protected>} />
            <Route path="/admin/admin-management/role-requests" element={<Protected allow={[]}><RoleRequestsPage /></Protected>} />
            <Route path="/admin/admin-management/:id" element={<Protected allow={[]}><AdminDetailPage /></Protected>} />
            {/* Support and Finance read; Super passes every level check. The API enforces the same. */}
            <Route path="/admin/users" element={<Protected allow={['support', 'finance']}><UsersPage /></Protected>} />
            <Route path="/admin/users/account/:id" element={<Protected allow={['support', 'finance']}><UserDetailPage /></Protected>} />
            <Route path="/admin/users/creators" element={<Protected allow={['support', 'finance']}><CreatorsPage /></Protected>} />
            <Route path="/admin/users/creators/:id" element={<Protected allow={['support', 'finance']}><CreatorDetailPage /></Protected>} />
            <Route path="/admin/users/brands" element={<Protected allow={['support', 'finance']}><BrandsPage /></Protected>} />
            <Route path="/admin/users/brands/:id" element={<Protected allow={['support', 'finance']}><BrandDetailPage /></Protected>} />
            <Route path="/admin/verifications" element={<Protected allow={['support']}><VerificationsPage /></Protected>} />
            <Route path="/admin/verifications/:id" element={<Protected allow={['support']}><VerificationReviewPage /></Protected>} />
            <Route path="/admin/campaigns" element={<Protected allow={['support']}><CampaignsPage /></Protected>} />
            <Route path="/admin/campaigns/:id" element={<Protected allow={['support']}><CampaignDetailPage /></Protected>} />
            <Route path="/admin/collaborations" element={<Protected allow={['support', 'finance']}><CollaborationsPage /></Protected>} />
            <Route path="/admin/collaborations/applications" element={<Protected allow={['support']}><ApplicationsPage /></Protected>} />
            <Route path="/admin/collaborations/applications/:id" element={<Protected allow={['support']}><ApplicationDetailPage /></Protected>} />
            <Route path="/admin/collaborations/:id" element={<Protected allow={['support', 'finance']}><CollaborationDetailPage /></Protected>} />
            <Route path="/admin/finance" element={<Protected allow={['finance']}><FinancePage /></Protected>} />
            <Route path="/admin/finance/transactions" element={<Protected allow={['finance']}><TransactionsPage /></Protected>} />
            <Route path="/admin/finance/transactions/:id" element={<Protected allow={['finance']}><TransactionDetailPage /></Protected>} />
            <Route path="/admin/disputes" element={<Protected allow={['support', 'finance']}><DisputesPage /></Protected>} />
            <Route path="/admin/disputes/:id" element={<Protected allow={['support', 'finance']}><DisputeDetailPage /></Protected>} />
            <Route path="/admin/support" element={<Protected allow={['support', 'finance']}><SupportPage /></Protected>} />
            <Route path="/admin/support/:id" element={<Protected allow={['support', 'finance']}><SupportTicketPage /></Protected>} />
            <Route path="/admin/finance/payouts" element={<Protected allow={['finance']}><PayoutsPage /></Protected>} />
            <Route path="/admin/finance/payouts/:id" element={<Protected allow={['finance']}><PayoutDetailPage /></Protected>} />
            <Route path="/admin/finance/revenue" element={<Protected allow={['finance']}><RevenuePage /></Protected>} />
            <Route path="/admin/profile" element={<ProfilePage />} />
            {/* Menu entries whose modules are not built yet: an honest "not built" page, not a bounce to login. */}
            {NAV_FLAT.filter((n) => !BUILT.has(n.path)).map((n) => (
              <Route key={n.path} path={n.path}
                element={<Protected allow={n.levels}><PlaceholderPage /></Protected>} />
            ))}
          </Route>
          <Route path="*" element={<Navigate to="/admin/login" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}