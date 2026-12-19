import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import mdx from '@astrojs/mdx';

export default defineConfig({
  output: 'static',
  site: 'https://game.kokoroou.com',
  integrations: [react(), mdx()],
  redirects: { '/guide/ca-ngua': '/guide/ludo' },
  server: { port: 4321 },
  vite: {
    server: {
      proxy: {
        '/api': { target: 'http://localhost:8787', changeOrigin: false },
      },
    },
  },
});
