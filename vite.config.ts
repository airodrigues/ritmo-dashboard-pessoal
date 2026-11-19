import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const removeDevelopmentSecrets: Plugin = {
  name: 'ritmo-remove-development-secrets',
  apply: (_config, environment) => environment.command === 'build' && environment.mode !== 'local-preview',
  generateBundle: {
    order: 'post',
    handler(_options, bundle) {
      delete bundle['.dev.vars'];
    },
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare(), removeDevelopmentSecrets],
  server: { port: 5173, strictPort: true },
  environments: {
    client: {
      build: { rollupOptions: { output: { manualChunks: { charts: ['recharts'] } } } },
    },
  },
});
