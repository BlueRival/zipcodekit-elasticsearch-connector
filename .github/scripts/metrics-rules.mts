// The health numbers kept in .github/metrics.json: coverage, how many tests there are, how
// long they take, lint problems, known vulnerabilities and the size of the package.
// vitest.config.mts reads the coverage from the file as its limits, so coverage that falls fails npm test. These rules
// say what a test run measured, and which numbers of the file no longer match it.

import { z } from 'zod';

export const METRICS_FILE = '.github/metrics.json';

export const COVERAGE_KINDS = [
  'lines',
  'branches',
  'functions',
  'statements',
] as const;

type CoverageKind = (typeof COVERAGE_KINDS)[number];

export type Coverage = Readonly<Record<CoverageKind, number>>;

export interface Metrics {
  /** Percent of the source the tests cover, per kind. */
  readonly coverage: Coverage;
  /** How many tests there are. */
  readonly tests: number;
  /** Every test's own time added up, in seconds, on the machine that measured it. */
  readonly testSeconds: number;
}

/** What the file holds. */
export interface MetricsFile extends Metrics {
  /** Lint problems. Every warning fails the lint here, so this stays 0. */
  readonly lintWarnings: number;
  /** Known vulnerabilities in the dependencies, as npm audit counts them. */
  readonly vulnerabilities: number;
  /** The size of the package against its ceiling. */
  readonly size: Size;
}

/** A published package that does the same job, measured the same way as this one. */
export interface Comparable {
  readonly name: string;
  readonly version: string;
  /** Its unpacked size on npm (dist.unpackedSize), in bytes. */
  readonly bytes: number;
  /** One line on why it compares. */
  readonly why: string;
}

/**
 * The size of what a user downloads: npm's unpacked size of the package. It may grow freely
 * up to the ceiling, 125 percent of the median of the comparable packages.
 */
export interface Size {
  /** The unpacked size of this package, as npm pack --dry-run reports it, in bytes. */
  readonly bytes: number;
  /** The most bytes the package may have: sizeCeiling of the comparable packages. */
  readonly ceiling: number;
  readonly comparables: readonly Comparable[];
}

const MAX_TESTS = 1_000_000;
const MAX_SECONDS = 1_000_000;
const MAX_BYTES = 1_000_000_000;

const MAX_TEXT = 100;
const MIN_COMPARABLES = 2;
const MAX_COMPARABLES = 5;

const percent = z.number().min(0).max(100);
const bytes = z.number().int().min(0).max(MAX_BYTES);

/** The schema of the file. */
export const metricsFileSchema = z.object({
  coverage: z.object({
    lines: percent,
    branches: percent,
    functions: percent,
    statements: percent,
  }),
  tests: z.number().int().min(0).max(MAX_TESTS),
  testSeconds: z.number().min(0).max(MAX_SECONDS),
  lintWarnings: z.number().int().min(0).max(MAX_TESTS),
  vulnerabilities: z.number().int().min(0).max(MAX_TESTS),
  size: z.object({
    bytes,
    ceiling: bytes,
    comparables: z
      .array(
        z.object({
          name: z.string().min(1).max(MAX_TEXT),
          version: z.string().min(1).max(MAX_TEXT),
          bytes,
          why: z
            .string()
            .min(1)
            .max(MAX_TEXT * 4),
        }),
      )
      .min(MIN_COMPARABLES)
      .max(MAX_COMPARABLES),
  }),
});

/** The part of vitest's coverage summary (coverage-summary.json) the rules read. */
export interface CoverageSummary {
  readonly total: Readonly<Record<CoverageKind, { readonly pct: number }>>;
}

/** The part of vitest's JSON report the rules read. */
export interface TestReport {
  readonly numTotalTests: number;
  readonly testResults: readonly {
    readonly assertionResults: readonly {
      readonly duration?: number | null | undefined;
    }[];
  }[];
}

const NAMES: Readonly<Record<CoverageKind, string>> = {
  lines: 'Line',
  branches: 'Branch',
  functions: 'Function',
  statements: 'Statement',
};

const RUN = `Run npm run metrics and commit ${METRICS_FILE}.`;

const MS_PER_SECOND = 1000;

/** The numbers one test run measured. */
export function measuredMetrics(
  summary: CoverageSummary,
  report: TestReport,
): Metrics {
  let milliseconds = 0;
  for (const file of report.testResults) {
    for (const test of file.assertionResults) {
      milliseconds += test.duration ?? 0;
    }
  }
  return {
    coverage: {
      lines: summary.total.lines.pct,
      branches: summary.total.branches.pct,
      functions: summary.total.functions.pct,
      statements: summary.total.statements.pct,
    },
    tests: report.numTotalTests,
    // To a tenth of a second: finer than that is noise.
    testSeconds: Math.round(milliseconds / (MS_PER_SECOND / 10)) / 10,
  };
}

/**
 * One line for each kind of coverage the run measured differently from the file, saying how
 * to bring the file up to date. Coverage that rose moves its bar up; coverage that fell has
 * already failed npm test. The test count and the test time are recorded, never judged here:
 * fewer, better tests are fine, and the test time depends on the machine.
 */
export function staleCoverage(
  recorded: Metrics,
  measured: Metrics,
): readonly string[] {
  const lines: string[] = [];
  for (const kind of COVERAGE_KINDS) {
    const before = recorded.coverage[kind];
    const after = measured.coverage[kind];
    if (before !== after) {
      lines.push(
        `${NAMES[kind]} coverage changed from ${String(before)} to ${String(after)} percent. ${RUN}`,
      );
    }
  }
  return lines;
}

/** The test count and the test time of a run, against the ones the file records. */
export function testReport(recorded: Metrics, measured: Metrics): string {
  return `${String(measured.tests)} tests took ${String(measured.testSeconds)} seconds here; ${METRICS_FILE} records ${String(recorded.tests)} tests in ${String(recorded.testSeconds)} seconds.`;
}

const CEILING_PERCENT = 125;
const PERCENT = 100;

/** 125 percent of the median size of the comparable packages, in whole bytes. */
export function sizeCeiling(comparables: readonly Comparable[]): number {
  const sizes = comparables
    .map(comparable => comparable.bytes)
    .toSorted((a, b) => a - b);
  const middle = Math.floor(sizes.length / 2);
  const median =
    sizes.length % 2 === 1
      ? (sizes[middle] ?? 0)
      : ((sizes[middle - 1] ?? 0) + (sizes[middle] ?? 0)) / 2;
  return Math.floor((median * CEILING_PERCENT) / PERCENT);
}

/** What the size of the packed package says against the file. */
export interface PackageSize {
  /** True when the package is above its ceiling, or the file's ceiling is wrong. */
  readonly fails: boolean;
  readonly text: string;
}

/**
 * The unpacked size of the packed package against the ceiling the file records. Growth below
 * the ceiling passes: only a package above it fails, and a ceiling that does not follow from
 * the comparable packages.
 */
export function packageSize(size: Size, measured: number): PackageSize {
  const ceiling = sizeCeiling(size.comparables);
  if (size.ceiling !== ceiling) {
    return {
      fails: true,
      text: `${METRICS_FILE} records a ceiling of ${String(size.ceiling)} bytes; its comparable packages give ${String(ceiling)}. ${RUN}`,
    };
  }
  if (measured > ceiling) {
    return {
      fails: true,
      text: `The package is ${String(measured)} bytes, above its ceiling of ${String(ceiling)}: ${String(CEILING_PERCENT)} percent of the median of ${String(size.comparables.length)} comparable packages. Make the package smaller.`,
    };
  }
  const under = `The package is ${String(measured)} bytes, under its ceiling of ${String(ceiling)}`;
  if (measured === size.bytes) {
    return { fails: false, text: `${under}, as ${METRICS_FILE} records.` };
  }
  return {
    fails: false,
    text: `${under}; ${METRICS_FILE} records ${String(size.bytes)}. ${RUN}`,
  };
}
