// The versions that work together: CONTRIBUTING.md of zipcodekit-client, under "Versions".

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

const lineOf = (version: string): string =>
  version.split('.').slice(0, 2).join('.');

const read = <Schema extends z.ZodType>(
  file: string,
  schema: Schema,
): z.output<Schema> => schema.parse(JSON.parse(readFileSync(file, 'utf8')));

const own = read(
  'package.json',
  z.object({
    version: z.string(),
    peerDependencies: z.object({ zipcodekit: z.string() }),
  }),
);
const shared = read(
  'node_modules/@zipcodekit/client/package.json',
  z.object({ version: z.string() }),
);

describe('the major and minor version', () => {
  // The release queue sets the version, then runs this, so a wrong one is never merged.
  it('stays at version 0 until the owner of Zipcode Kit says otherwise', () => {
    expect(own.version).toMatch(/^0\./u);
  });

  it('is the same for the shared client and zipcodekit', () => {
    expect(own.peerDependencies.zipcodekit).toBe(`${lineOf(shared.version)}.x`);
  });

  // The release queue raises the version of this package after the tests of a pull request, so
  // before that it can be behind.
  it('of this package is never ahead of them', () => {
    const [major = 0, minor = 0] = own.version.split('.').map(Number);
    const [sharedMajor = 0, sharedMinor = 0] = shared.version
      .split('.')
      .map(Number);
    expect(major).toBeLessThanOrEqual(sharedMajor);
    expect(major < sharedMajor || minor <= sharedMinor).toBe(true);
  });
});
