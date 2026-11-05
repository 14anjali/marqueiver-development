import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * The admin app runs on its own origin (admin.marqueiver.com) and its own dev
 * port, so it can never be reached from the public app by URL and never ships
 * inside the public bundle.
 *
 * Port 5174 rather than 5173 so both apps can run at once during development —
 * the admin panel is almost always being tested against a product flow.
 */
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    proxy: {
      // Same backend as the public app. There is one API; only the client is separate.
      '/api': { target: 'http://localhost:4000', changeOrigin: true },
      '/health': { target: 'http://localhost:4000', changeOrigin: true },
    },
  },
});
