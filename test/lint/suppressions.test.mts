// The search for comments that switch a lint rule or the type check off, run on small
// pieces of text.

import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { codeFiles, suppressionLines } from '../../lint/suppressions.mts';

// Each such comment is written in two parts here, so that this file has none itself.
const linter = (name: string, rest: string): string => `${name}-${rest}`;
const compiler = (rest: string): string => `@ts-${rest}`;

describe('suppressionLines', () => {
  it.each([
    `/* ${linter('oxlint', 'disable')} */`,
    `/* ${linter('oxlint', 'disable')} no-var */`,
    `/* ${linter('oxlint', 'enable')} */`,
    `// ${linter('oxlint', 'disable-next-line')} no-var`,
    `var a = 1; // ${linter('oxlint', 'disable-line')}`,
    `/* ${linter('eslint', 'disable')} */`,
    `/* ${linter('eslint', 'enable')} no-var */`,
    `// ${linter('eslint', 'disable-next-line')} no-var`,
    `var a = 1; // ${linter('eslint', 'disable-line')} no-var`,
    `// ${compiler('ignore')}`,
    `// ${compiler('expect-error')} the type is wrong`,
    `// ${compiler('nocheck')}`,
  ])('reports the line of %s', comment => {
    expect(suppressionLines(`const before = 1;\n${comment}\n`)).toEqual([2]);
  });

  it('reports every such line of a text, counted from 1', () => {
    const text = [
      `/* ${linter('oxlint', 'disable')} */`,
      'var a = 1;',
      `// ${compiler('ignore')}`,
      'const b: number = a;',
      `/* ${linter('oxlint', 'enable')} */`,
    ].join('\n');
    expect(suppressionLines(text)).toEqual([1, 3, 5]);
  });

  it.each([
    '',
    'const a = 1;\n',
    '// The linter is oxlint. A rule is never disabled here.',
    "const options = { disable: true, enable: false, name: 'ts-ignore' };",
    '// prettier-ignore',
  ])('reports no line of %j', text => {
    expect(suppressionLines(text)).toEqual([]);
  });
});

describe('codeFiles', () => {
  it('finds the code of the package, its tests and its checks, and nothing installed or built', () => {
    const files = codeFiles(fileURLToPath(new URL('../..', import.meta.url)));
    expect(files).toEqual(
      expect.arrayContaining([
        '.github/scripts/metrics.mts',
        'lint/suppressions.mts',
        'src/index.ts',
        'test/lint/suppressions.test.mts',
      ]),
    );
    expect(
      files.filter(file => /node_modules|dist|\.real/u.test(file)),
    ).toEqual([]);
  });
});
