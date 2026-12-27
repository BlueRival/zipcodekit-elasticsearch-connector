import { defineConfig } from 'vitest/config';
import metrics from './.github/metrics.json' with { type: 'json' };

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
    // The JSON report gives .github/scripts/metrics.mts the test count and the test time.
    reporters: ['default', 'json'],
    outputFile: { json: 'coverage/tests.json' },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'json-summary'],
      include: ['src/**'],
      // The shared client is tested in its own repository, down to every line.
      exclude: ['src/shared/**'],
      // Coverage never falls: the limits are the coverage recorded in .github/metrics.json,
      // and npm run metrics raises them to what the tests measure.
      thresholds: metrics.coverage,
    },
  },
});
