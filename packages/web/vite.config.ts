import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5183,
    // One origin, like CloudFront: /api and /img go to the backend (yarn dev).
    proxy: {
      '/api': 'http://127.0.0.1:3183',
      '/img': 'http://127.0.0.1:3183',
    },
  },
});
