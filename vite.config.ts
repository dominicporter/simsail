import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Three.js alone is about 600 kB minified.
  build: { chunkSizeWarningLimit: 1000 },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
