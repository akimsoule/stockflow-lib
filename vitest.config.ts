import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    globals: true,
    coverage: {
      provider: 'v8',
      reportsDirectory: 'coverage',
      reporter: ['text', 'html', 'lcov'],
      all: true,
  include: ['src/**/*.ts'],
  exclude: ['src/types.ts', 'src/main.ts'],
  thresholds: { lines: 100, functions: 100, statements: 100 }
    }
  }
});
