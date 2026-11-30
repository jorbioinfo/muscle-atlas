import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: process.env.ATLAS_BASE ?? '/',
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
