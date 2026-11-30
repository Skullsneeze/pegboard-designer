import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [vue()],
  // Loaded on demand; without this the dev server reloads the page on first use.
  optimizeDeps: { include: ['jszip', 'fast-xml-parser'] },
  test: { include: ['{src,scripts,tests}/**/*.test.ts'] },
});
