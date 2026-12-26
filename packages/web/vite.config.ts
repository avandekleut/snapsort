import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// One origin, like CloudFront: /api and /img go to the backend (yarn dev), and
// /s3 to MinIO so a phone can upload pictures (the backend's S3_PUBLIC_PATH=/s3
// makes upload URLs relative). The dev server and `vite preview` share it.
// The backend checks a request's Origin against the address it was made to (so
// a phone on the LAN works), but the proxy rewrites Host: pass it on.
const target = process.env.BACKEND_URL ?? 'http://127.0.0.1:3183';
const backend = {
  target,
  configure: (p: {
    on: (
      e: 'proxyReq',
      f: (
        req: { setHeader: (k: string, v: string) => void },
        incoming: { headers: { host?: string } },
      ) => void,
    ) => void;
  }) =>
    p.on('proxyReq', (req, incoming) => {
      if (incoming.headers.host)
        req.setHeader('x-forwarded-host', incoming.headers.host);
    }),
};
const proxy = {
  '/api': backend,
  '/img': target,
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
  server: { port: Number(process.env.PORT ?? 5183), proxy },
  preview: { port: 4183, proxy },
});
