import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// One origin, like CloudFront: /api and /img go to the backend (yarn dev), and
// /s3 to MinIO so a phone can upload pictures (the backend's S3_PUBLIC_PATH=/s3
// makes upload URLs relative). The dev server and `vite preview` share it.
const proxy = {
  '/api': 'http://127.0.0.1:3183',
  '/img': 'http://127.0.0.1:3183',
  '/s3': {
    target: 'http://127.0.0.1:9030',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/s3/, ''),
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { port: 5183, proxy },
  preview: { port: 4183, proxy },
});
