import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// /api is proxied to the Express server so the browser never hits CORS in development.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:5000', changeOrigin: true },
    },
  },
});
