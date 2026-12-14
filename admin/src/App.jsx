import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './lib/auth';
import Protected from './components/Protected';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import ChangePasswordPage from './pages/ChangePasswordPage';
import AdminManagementPage from './pages/AdminManagementPage';
import AdminDetailPage from './pages/AdminDetailPage';
import RoleRequestsPage from './pages/RoleRequestsPage';
import ProfilePage from './pages/ProfilePage';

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
            path="/admin/dashboard"
            element={<Protected><DashboardPage /></Protected>}
          />
          {/* Super Admin only: `allow={[]}` admits no other level. The API enforces it as well. */}
          <Route path="/admin/admin-management" element={<Protected allow={[]}><AdminManagementPage /></Protected>} />
          <Route path="/admin/admin-management/role-requests" element={<Protected allow={[]}><RoleRequestsPage /></Protected>} />
          <Route path="/admin/admin-management/:id" element={<Protected allow={[]}><AdminDetailPage /></Protected>} />
          <Route path="/admin/profile" element={<Protected><ProfilePage /></Protected>} />
          <Route
            path="/admin/change-password"
            element={<Protected allowPendingPasswordChange><ChangePasswordPage /></Protected>}
          />
          <Route path="*" element={<Navigate to="/admin/login" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}