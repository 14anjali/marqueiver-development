import BrandDashboard from '../components/dashboard/BrandDashboard';
import CreatorDashboard from '../components/dashboard/CreatorDashboard';
import { useAuth } from '../lib/auth';

/**
 * The landing screen after sign-in, for whichever role signed in.
 *
 * One route, two screens. They were one screen with `isBrand` branches through
 * it, and that is why neither was finished: a brand's question is "what is
 * waiting on my review and what needs funding", a creator's is "what do I owe,
 * and what can I apply for", and the two lists share a container and almost
 * nothing else. Splitting them means each can answer its own question without
 * the other's ternaries running through it.
 *
 * ── The bug this removes ────────────────────────────────────────────────────
 *
 * The shared version's first quick action, and its header button, sent everyone
 * to `/discover`. That route is `RoleRoute allow={['brand']}`, so a creator
 * clicking "Browse brands" or "Find brands" was redirected straight back to the
 * dashboard — the most prominent control on a creator's first screen did
 * nothing, visibly. There is no creator-facing brands directory in this product
 * (`GET /api/discovery/brands` exists; no route renders it), so the creator
 * dashboard's primary action is the campaign list, which is where a creator
 * actually finds work. Adding a route would be a new screen, not a fix to this
 * one, and it is recorded as the open item it is rather than guessed at here.
 *
 * ── The role comes from the server ──────────────────────────────────────────
 *
 * `user.role` is read from the session the API issued, not from a query
 * parameter, localStorage or a signup selection. It decides which screen renders
 * and nothing about authorisation: every endpoint either screen calls enforces
 * the role itself, so a tampered client value shows the wrong dashboard and gets
 * 403s from it rather than access to anything.
 */
export default function DashboardPage() {
  const { user } = useAuth();
  return user?.role === 'creator' ? <CreatorDashboard /> : <BrandDashboard />;
}