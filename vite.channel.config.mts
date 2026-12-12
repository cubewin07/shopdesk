import { defineConfig } from 'vite';

// Builds the stdio channel server (src/channel/main.ts) into one Node file Claude Code can run.
export default defineConfig({
  build: {
    ssr: 'src/channel/main.ts',
    outDir: 'dist-channel',
    emptyOutDir: true,
    target: 'node20',
    rollupOptions: { output: { format: 'es', entryFileNames: 'shopdesk-channel.mjs' } },
  },
  ssr: { noExternal: true },
});
