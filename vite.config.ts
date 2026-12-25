import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages (project site) 配下で公開するため base は /plot-note-web/ 固定。
export default defineConfig({
  base: '/plot-note-web/',
  plugins: [react()],
});
