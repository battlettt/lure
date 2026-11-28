import { defineConfig } from 'vite';

export default defineConfig({
  root: __dirname,
  base: process.env.LURE_BASE ?? '/',
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
});
