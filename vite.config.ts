import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { buildRendererCsp } from './electron/services/windowSecurity';

function injectProductionCspPlugin(): Plugin {
  return {
    name: 'inject-production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const csp = buildRendererCsp({ isDev: false, forMeta: true });
      const metaTag = `    <meta http-equiv="Content-Security-Policy" content="${csp}" />`;
      return html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n${metaTag}`);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), injectProductionCspPlugin()],
  base: './',
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'src/shared'),
      '@renderer': path.resolve(__dirname, 'src/renderer'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
