// Property tests: records made up by fast-check, every value that the core allows, come back
// from the real Elasticsearch as they went in.

import assert from 'node:assert/strict';
import {
  assert as check,
  integer,
  property,
  record,
  string,
  stringMatching,
  uniqueArray,
} from 'fast-check';
import { beforeAll, describe, it } from 'vitest';
import { z } from 'zod';
import type { Batch } from 'zipcodekit';
import { send, target } from './target.ts';

const area = integer({ min: 0, max: 1e13 });
const areas = { landM2: area, waterM2: area };
// Objects like those that JSON.parse makes.
const plain = { noNullPrototype: true };
const zip = stringMatching(/^\d{5}$/u);
// A coordinate has at most seven decimals, which is a centimeter.
const degrees = (most: number) =>
  integer({ min: -most * 1e7, max: most * 1e7 }).map(value => value / 1e7);

const points = uniqueArray(
  record({ zip, lon: degrees(180), lat: degrees(90), ...areas }, plain),
  { minLength: 1, selector: point => point.zip },
);
const states = uniqueArray(
  record(
    {
      zip,
      state: stringMatching(/^[A-Z]{2}$/u),
      fips: stringMatching(/^\d{2}$/u),
      // The core refuses a control character in a name.
      name: string({ minLength: 1, maxLength: 50, unit: 'binary' }).filter(
        text => !/\p{Cc}/u.test(text),
      ),
      ...areas,
    },
    plain,
  ),
  { minLength: 1, selector: state => `${state.zip} ${state.state}` },
);

const hitsSchema = z.object({
  hits: z.object({ hits: z.array(z.object({ _source: z.looseObject({}) })) }),
});
const readAll = async (part: string): Promise<object> =>
  hitsSchema
    .parse(await send('GET', `zipcodekit-${part}/_search?size=1000`))
    .hits.hits.map(({ _source: found }) => found);
const readPoints = async (): Promise<object> => await readAll('points');
const readStates = async (): Promise<object> => await readAll('states');

const size = z.number();
const sizes = { landM2: size, waterM2: size };
const pointsSchema = z.array(
  z.object({ zip: z.string(), lon: z.number(), lat: z.number(), ...sizes }),
);
const statesSchema = z.array(
  z.object({
    zip: z.string(),
    state: z.string(),
    fips: z.string(),
    name: z.string(),
    ...sizes,
  }),
);

async function load(batch: Batch): Promise<void> {
  const connector = await target.connect();
  try {
    const { part } = batch;
    await connector.prepare([part]);
    const started = await connector.begin({ year: 2030, parts: [part] });
    await started.write(batch);
    await started.commit();
  } finally {
    await connector.close();
  }
}

beforeAll(async () => {
  await target.reset();
});

describe('what goes in comes out', () => {
  it('for points anywhere on the earth', async () => {
    await check(
      property(points, async records => {
        await load({ part: 'points', records });
        const found = pointsSchema.parse(await readPoints());
        assert.equal(found.length, records.length);
        assert.deepEqual(new Set(found), new Set(records));
      }),
      { numRuns: 50 },
    );
  });

  it('for names with any character', async () => {
    await check(
      property(states, async records => {
        await load({ part: 'states', records });
        const found = statesSchema.parse(await readStates());
        assert.equal(found.length, records.length);
        assert.deepEqual(new Set(found), new Set(records));
      }),
      { numRuns: 50 },
    );
  });
});
