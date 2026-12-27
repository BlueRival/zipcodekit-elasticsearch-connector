import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.{js,ts,mts}'],
    environment: 'node',
    globalSetup: 'test/contract/start-database.ts',
    // The tests share one database.
    fileParallelism: false,
    globals: true,
    bail: 1,
    // Wall time depends on how busy the machine is. The clock only ends a test that hangs; it
    // never judges speed.
    testTimeout: 60_000,
    // The JSON report gives .github/scripts/metrics.mts the test time.
    reporters: ['default', 'json'],
    outputFile: { json: 'coverage/tests.json' },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'json-summary'],
      include: ['src/**'],
      // The shared client is tested in its own repository, down to every line.
      exclude: ['src/shared/**'],
      // A floor for each kind. Above it, coverage may fall as well as rise.
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});
