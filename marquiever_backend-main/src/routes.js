import { Router } from 'express';
import authRoutes from './modules/auth/auth.routes.js';
import userRoutes from './modules/users/users.routes.js';
import discoveryRoutes from './modules/discovery/discovery.routes.js';
import dealRoutes from './modules/deals/deals.routes.js';
import messagingRoutes from './modules/messaging/messaging.routes.js';
import paymentRoutes from './modules/payments/payments.routes.js';
import reviewRoutes from './modules/reviews/reviews.routes.js';
import verificationRoutes from './modules/users/verifications/verifications.routes.js';
import notificationRoutes from './modules/notifications/notifications.routes.js';
import adminRoutes from './modules/admin/admin.routes.js';
import instagramRoutes from './modules/instagram/instagram.routes.js';
import youtubeRoutes from './modules/youtube/youtube.routes.js';
import facebookRoutes from './modules/facebook/facebook.routes.js';
import campaignsRoutes from './modules/campaigns/campaigns.routes.js';
import policiesRoutes from './modules/policies/policies.routes.js';
import walletRoutes from './modules/wallet/wallet.routes.js';
import metaRoutes from './modules/meta/meta.routes.js';
import supportRoutes from './modules/support/support.routes.js';
import ticketRoutes from './modules/support/tickets.routes.js';
const api = Router();
api.use('/auth', authRoutes);
// Instagram routes register both /auth/instagram* and /instagram* per SRS §5.
api.use('/', instagramRoutes);
api.use('/users', userRoutes);
api.use('/discovery', discoveryRoutes);
api.use('/deals', dealRoutes);
api.use('/campaigns', campaignsRoutes);
api.use('/policies', policiesRoutes);
api.use('/wallet', walletRoutes);
api.use('/messages', messagingRoutes);
api.use('/payments', paymentRoutes);
api.use('/reviews', reviewRoutes);
api.use('/verifications', verificationRoutes);
api.use('/notifications', notificationRoutes);
api.use('/admin', adminRoutes);
api.use('/support', supportRoutes);
api.use('/tickets', ticketRoutes);
api.use('/', youtubeRoutes);
api.use('/', facebookRoutes);
/**
 * Meta endpoints that belong to no single platform module: the public data
 * deletion status lookup. Mounted at the root because the router writes its own
 * full paths — see meta.routes.js.
 */
api.use('/', metaRoutes);
export default api;