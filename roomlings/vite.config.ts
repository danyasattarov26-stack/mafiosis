import { defineConfig } from 'vite';
export default defineConfig({ base: './', optimizeDeps: { include: ['@dimforge/rapier3d-compat'] }, build: { target: 'es2022', chunkSizeWarningLimit: 2000 } });
