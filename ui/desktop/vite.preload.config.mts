import { defineConfig } from 'vite';
import { previewPreloadDirectory } from './vite.preview';

// https://vitejs.dev/config
export default defineConfig(({ command }) => ({
  build: {
    ssr: true,
    outDir: command === 'serve' ? previewPreloadDirectory() : '.vite/build',
    rollupOptions: {
      input: { preload: 'src/preload.ts', completionPopupPreload: 'src/completionPopupPreload.ts' },
      output: {
        format: 'cjs',
        inlineDynamicImports: false,
        entryFileNames: '[name].js'
      },
      external: ['electron']
    }
  }
}));
