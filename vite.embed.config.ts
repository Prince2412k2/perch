import { defineConfig } from 'vite';

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: '.output/embed', emptyOutDir: true, target: 'es2022',
    lib: { entry: 'embed/index.tsx', formats: ['iife'], name: 'Perch', fileName: () => 'perch.js' },
  },
} as any);
