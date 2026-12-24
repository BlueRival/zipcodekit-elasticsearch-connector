import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import {
  measuredMetrics,
  packageSize,
  sizeCeiling,
  staleCoverage,
  testReport,
  type Metrics,
} from '../../.github/scripts/metrics-rules.mts';

const RECORDED: Metrics = {
  coverage: { lines: 100, branches: 99.03, functions: 100, statements: 100 },
  tests: 273,
  testSeconds: 9.6,
};

const RUN = 'Run npm run metrics and commit .github/metrics.json.';

const pct = (value: number): { readonly pct: number } => ({ pct: value });

describe('measuredMetrics', () => {
  it('takes the total coverage, the test count and the test time added up', () => {
    const summary = {
      total: {
        lines: pct(100),
        branches: pct(99.03),
        functions: pct(100),
        statements: pct(100),
      },
    };
    const results = {
      numTotalTests: 3,
      testResults: [
        { assertionResults: [{ duration: 4000.04 }, { duration: 5571.84 }] },
        { assertionResults: [{ duration: null }, {}] },
      ],
    };

    assert.deepEqual(measuredMetrics(summary, results), {
      ...RECORDED,
      tests: 3,
    });
  });

  it('counts a run with no test time as 0 seconds', () => {
    const summary = {
      total: {
        lines: pct(0),
        branches: pct(0),
        functions: pct(0),
        statements: pct(0),
      },
    };

    assert.equal(
      measuredMetrics(summary, { numTotalTests: 0, testResults: [] })
        .testSeconds,
      0,
    );
  });
});

describe('staleCoverage', () => {
  it('finds nothing when the file holds the measured coverage', () => {
    assert.deepEqual(
      staleCoverage(RECORDED, { ...RECORDED, tests: 280, testSeconds: 20 }),
      [],
    );
  });

  it('names each kind of coverage that changed, so its bar moves', () => {
    const changed = {
      ...RECORDED,
      coverage: { ...RECORDED.coverage, lines: 99.5, branches: 100 },
    };

    assert.deepEqual(staleCoverage(RECORDED, changed), [
      `Line coverage changed from 100 to 99.5 percent. ${RUN}`,
      `Branch coverage changed from 99.03 to 100 percent. ${RUN}`,
    ]);
  });
});

describe('testReport', () => {
  it('gives the measured test count and time against the recorded ones', () => {
    assert.equal(
      testReport(RECORDED, { ...RECORDED, tests: 280, testSeconds: 11.3 }),
      '280 tests took 11.3 seconds here; .github/metrics.json records 273 tests in 9.6 seconds.',
    );
  });
});

// Three comparable packages of 1000, 2000 and 3000 bytes: median 2000, ceiling 2500.
const COMPARABLES = [
  { name: 'a', version: '1.0.0', bytes: 3000, why: 'Merges objects.' },
  { name: 'b', version: '1.0.0', bytes: 1000, why: 'Clones objects.' },
  { name: 'c', version: '1.0.0', bytes: 2000, why: 'Merges objects.' },
];

describe('sizeCeiling', () => {
  it('is 125 percent of the median of an odd number of packages', () => {
    assert.equal(sizeCeiling(COMPARABLES), 2500);
  });

  it('takes the mean of the middle two of an even number of packages', () => {
    assert.equal(
      sizeCeiling([
        ...COMPARABLES,
        { name: 'd', version: '1.0.0', bytes: 4001, why: 'Merges.' },
      ]),
      3125,
    );
  });

  it('rounds down to whole bytes', () => {
    assert.equal(
      sizeCeiling([
        { name: 'a', version: '1.0.0', bytes: 1001, why: 'Merges.' },
        { name: 'b', version: '1.0.0', bytes: 1001, why: 'Merges.' },
      ]),
      1251,
    );
  });
});

describe('packageSize', () => {
  const size = { bytes: 2400, ceiling: 2500, comparables: COMPARABLES };

  it('fails a package above the ceiling, with both sizes', () => {
    assert.deepEqual(packageSize(size, 2501), {
      fails: true,
      text: 'The package is 2501 bytes, above its ceiling of 2500: 125 percent of the median of 3 comparable packages. Make the package smaller.',
    });
  });

  it('passes a package that grew but stays under the ceiling', () => {
    assert.deepEqual(packageSize(size, 2450), {
      fails: false,
      text: `The package is 2450 bytes, under its ceiling of 2500; .github/metrics.json records 2400. ${RUN}`,
    });
  });

  it('passes a package at the ceiling, of the recorded size', () => {
    assert.deepEqual(packageSize({ ...size, bytes: 2500 }, 2500), {
      fails: false,
      text: 'The package is 2500 bytes, under its ceiling of 2500, as .github/metrics.json records.',
    });
  });

  it('fails a recorded ceiling that does not follow from the comparable packages', () => {
    assert.deepEqual(packageSize({ ...size, ceiling: 9000 }, 2400), {
      fails: true,
      text: `.github/metrics.json records a ceiling of 9000 bytes; its comparable packages give 2500. ${RUN}`,
    });
  });
});
