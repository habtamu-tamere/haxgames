import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react()],
  root: resolve(process.cwd(), 'web'),
  server: {
    host: '0.0.0.0',
    port: 3000,
    proxy: { '/api': 'http://localhost:3001', '/healthz': 'http://localhost:3001' }
  },
  build: { outDir: resolve(process.cwd(), 'dist/web'), emptyOutDir: true }
});
