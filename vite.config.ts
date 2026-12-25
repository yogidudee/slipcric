import { defineConfig } from 'vite';

// Relative base so the build works from any sub-path (Cloudflare Pages, Vercel, Capacitor file://).
export default defineConfig({
  base: './',
  build: { target: 'es2020', chunkSizeWarningLimit: 1200 },
  server: { host: true },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
} as any);
