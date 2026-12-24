// Keeps .github/metrics.json in step with the tests. Run after npm test, from the root of the
// repository; npm test leaves its coverage summary and its JSON report in coverage/.
//
//   write  records what the test run measured in the file, with the lint problems, the known
//          vulnerabilities and the size of the package from the reports npm run metrics leaves
//          in coverage/, keeps the comparable packages, and sets the size ceiling from them
//          (npm run metrics does this).
//   check  fails when the file no longer holds the coverage the run measured, or the package
//          is above its size ceiling, and notes the test count, the test time and the size
//          against the file (CI does this, after it writes coverage/pack.json).

import { readFileSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { parseWith } from './parse.mts';
import {
  METRICS_FILE,
  measuredMetrics,
  metricsFileSchema,
  packageSize,
  sizeCeiling,
  staleCoverage,
  testReport,
} from './metrics-rules.mts';

const SUMMARY_FILE = 'coverage/coverage-summary.json';
const REPORT_FILE = 'coverage/tests.json';
const LINT_FILE = 'coverage/lint.json';
const AUDIT_FILE = 'coverage/audit.json';
const PACK_FILE = 'coverage/pack.json';
const USAGE = 'Usage: node .github/scripts/metrics.mts write|check';

const MAX_TESTS = 1_000_000;

const percent = z.number().min(0).max(100);
const count = z.number().int().min(0).max(MAX_TESTS);

const total = z.object({ pct: percent });

const summarySchema = z.object({
  total: z.object({
    lines: total,
    branches: total,
    functions: total,
    statements: total,
  }),
});

const reportSchema = z.object({
  numTotalTests: count,
  testResults: z
    .array(
      z.object({
        assertionResults: z
          .array(z.object({ duration: z.number().min(0).nullish() }))
          .max(MAX_TESTS),
      }),
    )
    .max(MAX_TESTS),
});

const MAX_TEXT = 100;

// oxlint -f json: one entry per problem.
const lintSchema = z.object({
  diagnostics: z
    .array(z.object({ severity: z.string().max(MAX_TEXT) }))
    .max(MAX_TESTS),
});

// npm audit --json.
const auditSchema = z.object({
  metadata: z.object({ vulnerabilities: z.object({ total: count }) }),
});

// npm pack --dry-run --json: one entry for the one package, with its unpacked size: the
// measure npm gives every published package as dist.unpackedSize.
const packSchema = z.tuple([
  z.object({
    unpackedSize: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  }),
]);

const readText = (file: string): string => readFileSync(file, 'utf8');

try {
  const action = process.argv[2];
  if (action !== 'write' && action !== 'check') {
    throw new Error(USAGE);
  }
  const measured = measuredMetrics(
    parseWith(
      summarySchema,
      JSON.parse(readText(SUMMARY_FILE)),
      `${SUMMARY_FILE} is not a coverage summary`,
    ),
    parseWith(
      reportSchema,
      JSON.parse(readText(REPORT_FILE)),
      `${REPORT_FILE} is not a vitest JSON report`,
    ),
  );
  const recorded = parseWith(
    metricsFileSchema,
    JSON.parse(readText(METRICS_FILE)),
    `${METRICS_FILE} is not valid`,
  );
  const [{ unpackedSize }] = parseWith(
    packSchema,
    JSON.parse(readText(PACK_FILE)),
    `${PACK_FILE} is not an npm pack JSON report`,
  );
  if (action === 'write') {
    const lint = parseWith(
      lintSchema,
      JSON.parse(readText(LINT_FILE)),
      `${LINT_FILE} is not an oxlint JSON report`,
    );
    const audit = parseWith(
      auditSchema,
      JSON.parse(readText(AUDIT_FILE)),
      `${AUDIT_FILE} is not an npm audit JSON report`,
    );
    const metrics = {
      ...recorded,
      ...measured,
      lintWarnings: lint.diagnostics.length,
      vulnerabilities: audit.metadata.vulnerabilities.total,
      size: {
        ...recorded.size,
        bytes: unpackedSize,
        ceiling: sizeCeiling(recorded.size.comparables),
      },
    };
    writeFileSync(METRICS_FILE, `${JSON.stringify(metrics, null, 2)}\n`);
  } else {
    const stale = staleCoverage(recorded, measured);
    for (const line of stale) {
      console.log(`::error::${line}`);
    }
    console.log(`::notice::${testReport(recorded, measured)}`);
    const size = packageSize(recorded.size, unpackedSize);
    console.log(`::${size.fails ? 'error' : 'notice'}::${size.text}`);
    if (stale.length > 0 || size.fails) {
      process.exitCode = 1;
    }
  }
} catch (caught) {
  if (!(caught instanceof Error)) {
    throw caught;
  }
  console.error(caught.message);
  process.exitCode = 1;
}
