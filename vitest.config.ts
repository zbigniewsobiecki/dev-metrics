import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    // Note: tests/integration/** runs as part of the regular test suite — they
    // use seedDb() helpers (in-memory-style SQLite via temp file) so they're fast.
    environment: 'node',
    globals: false,
    reporters: ['default'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      exclude: ['dist/**', 'tests/**', '**/*.test.ts', 'web/**'],
    },
  },
});
