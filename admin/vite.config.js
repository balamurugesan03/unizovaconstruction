import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Dev API target; set API_URL (e.g. http://localhost:5001) when port 5000 is taken by another app
const API = process.env.API_URL || 'http://localhost:5000';

// The panel lives at <app base>/admin/ (e.g. /construction/admin/ in production, /admin/ in dev)
export default defineConfig(({ mode }) => ({
  base: `${mode === 'production' ? loadEnv(mode, process.cwd(), '').VITE_BASE_PATH || '/' : '/'}admin/`,
  plugins: [react(), tailwindcss()],
  server: {
    port: 5174,
    proxy: { '/api': API, '/uploads': API },
  },
}));
