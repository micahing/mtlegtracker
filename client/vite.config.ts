import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

const isStaticPages = process.env.VITE_STATIC_MODE === 'true';

export default defineConfig({
  root: path.resolve(__dirname),
  base: isStaticPages ? './' : '/',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: path.resolve(__dirname, isStaticPages ? 'dist-pages' : 'dist'),
    emptyOutDir: true,
  },
});
