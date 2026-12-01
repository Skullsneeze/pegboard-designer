import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [vue()],
  // three.js is about 600 kB and only loads with the 3D preview.
  build: { chunkSizeWarningLimit: 700 },
  // Loaded on demand; without this the dev server reloads the page on first use.
  optimizeDeps: {
    include: ['jszip', 'fast-xml-parser', 'three', 'three/addons/controls/OrbitControls.js'],
  },
  test: { include: ['{src,scripts,tests}/**/*.test.ts'] },
});
