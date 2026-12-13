import { defineConfig } from 'vite';

// The terminal runner (src/standalone/main.ts) and Claude's read-only ShopManager proxy as Node files: everything bundled, run with plain `node`.
export default defineConfig({
  ssr: { noExternal: true },
  build: {
    ssr: true,
    outDir: 'dist-standalone',
    emptyOutDir: true,
    minify: false,
    target: 'node22',
    rollupOptions: { input: { 'sapo-claude': 'src/standalone/main.ts', 'sm-proxy': 'src/standalone/sm-proxy-main.ts' }, output: { entryFileNames: '[name].mjs', format: 'es' } },
  },
});
