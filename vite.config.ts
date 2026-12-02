import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  base: '/truck-navigation-simulator/',
  test: { include: ['tests/**/*.test.ts'] },
  build: { chunkSizeWarningLimit: 1800 },
});
