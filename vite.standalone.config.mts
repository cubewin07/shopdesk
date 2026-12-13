import { defineConfig } from 'vite';

// The terminal runner (src/standalone/main.ts) as one Node file: everything bundled, run with plain `node`.
export default defineConfig({
  ssr: { noExternal: true },
  build: {
    ssr: 'src/standalone/main.ts',
    outDir: 'dist-standalone',
    emptyOutDir: true,
    minify: false,
    target: 'node22',
    rollupOptions: { output: { entryFileNames: 'sapo-claude.mjs', format: 'es' } },
  },
});
