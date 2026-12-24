// Fails when a JavaScript or TypeScript file has a comment that switches a lint rule or the
// type check off for the code next to it. The linter has no setting that refuses those
// comments, so this reads the text of each file. `npm run lint` runs it after the linter.
// test/lint/suppressions.test.mts runs the search on small pieces of text.

import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// How each such comment starts, for the linter, for ESLint and for the TypeScript compiler.
const SUPPRESSION =
  /(?:eslint|oxlint)-(?:disable|enable)|@ts-(?:ignore|expect-error|nocheck)/u;

const FOUND =
  'This line switches a lint rule or the type check off. Remove it and fix the code it hides.';

// The files the linter and the type check read.
const CODE_FILES = '**/*.{js,cjs,mjs,ts,cts,mts}';

// Folders of files that nobody here wrote: installed, built or measured.
const NOT_OURS = ['node_modules', 'dist', 'coverage', '.real', '.git'];

/**
 * The numbers of the lines of a text that switch a lint rule or the type check off. The
 * first line is 1. A line counts wherever the words are, in a comment or not.
 */
export function suppressionLines(text: string): readonly number[] {
  return text
    .split('\n')
    .flatMap((line, index) => (SUPPRESSION.test(line) ? [index + 1] : []));
}

/** The code files under a folder, in the order of their names. */
export function codeFiles(root: string): readonly string[] {
  // `**` leaves out folders whose names start with a dot, so .github is named.
  return globSync([CODE_FILES, `.github/${CODE_FILES}`], {
    cwd: root,
    exclude: NOT_OURS,
  }).toSorted((one, other) => one.localeCompare(other));
}

// Prints each line that was found. Returns the exit code: 0 when there is none.
function main(): number {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const found = codeFiles(root).flatMap(file =>
    suppressionLines(readFileSync(join(root, file), 'utf8')).map(
      line => `${file}:${String(line)}`,
    ),
  );
  for (const place of found) {
    console.error(`${place}: ${FOUND}`);
  }
  return found.length === 0 ? 0 : 1;
}

if (import.meta.main) {
  process.exitCode = main();
}
