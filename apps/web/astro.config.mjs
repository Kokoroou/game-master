import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import mdx from '@astrojs/mdx';
import { fileURLToPath } from 'node:url';

// Gốc repo: web nhập spec từ games/ và gói WASM từ crates/gm-wasm/pkg/web lúc build.
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  output: 'static',
  site: 'https://game.kokoroou.com',
  integrations: [react(), mdx()],
  redirects: { '/guide/ca-ngua': '/guide/ludo', '/guide/mnk': '/guide/caro', '/en/guide/mnk': '/en/guide/caro' },
  server: { port: 4321 },
  vite: {
    worker: { format: 'es' },
    server: {
      fs: { allow: [repoRoot] },
      proxy: {
        '/api': { target: 'http://localhost:8787', changeOrigin: false },
      },
    },
  },
});
