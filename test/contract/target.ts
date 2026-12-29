// The real database, as the test kit of the core wants it. The queries are those of the
// README, so what people copy from there is what is tested.

import { readFileSync } from 'node:fs';
import { Client } from '@elastic/elasticsearch';
import { vi } from 'vitest';
import { z } from 'zod';
import { PARTS, type Tables } from 'zipcodekit';
import type { DatabaseTarget, Queries } from 'zipcodekit/test-kit';
import { connect } from '../../src/connector.ts';

const METERS = 1000;

export const url = (): string =>
  z.string().parse(process.env['ZIPCODEKIT_TEST_URL']);

const blocks = Array.from(
  readFileSync('README.md', 'utf8').matchAll(
    /```json\nGET (?<path>\S+)\n(?<body>[^`]+)```/gu,
  ),
  ({ groups }) => ({ path: groups?.['path'], body: groups?.['body'] }),
);
const blockSchema = z.object({ path: z.string(), body: z.string() });
const [zipQuery, stateQuery, nearQuery, atQuery] = z
  .tuple([blockSchema, blockSchema, blockSchema, blockSchema])
  .parse(blocks);

/** Sends a request on a connection of its own, as another program would. */
export async function send(
  method: 'GET' | 'PUT' | 'POST' | 'DELETE',
  path: string,
  body?: string,
): Promise<object> {
  const client = new Client({ node: url() });
  try {
    return z.looseObject({}).parse(
      await client.transport.request(
        {
          method,
          path: `/${path}`,
          ...(body === undefined ? {} : { body }),
        },
        { headers: { 'content-type': 'application/json' } },
      ),
    );
  } finally {
    await client.close();
  }
}

const hitsSchema = z.object({
  hits: z.object({
    hits: z.array(
      z.object({
        _source: z.object({
          zip: z.string(),
          lon: z.number().default(0),
          lat: z.number().default(0),
          tags: z.array(z.string()).readonly().default([]),
        }),
      }),
    ),
  }),
});

type Found = z.output<typeof hitsSchema>['hits']['hits'][number]['_source'];

// Runs a query of the README with other values in the place of its examples.
async function search(
  { path, body }: Readonly<z.output<typeof blockSchema>>,
  values: Readonly<Record<string, string>>,
): Promise<readonly Found[]> {
  let text = body;
  for (const [example, value] of Object.entries(values)) {
    text = text.replaceAll(example, value);
  }
  const { hits } = hitsSchema.parse(await send('GET', path, text));
  return hits.hits.map(({ _source: found }) => found);
}

const zipsOf = (found: readonly Found[]): readonly string[] =>
  found.map(({ zip }) => zip);

/** The ZIPs in an alias or an index. */
export const zipsIn = async (name: string): Promise<readonly string[]> =>
  zipsOf(await search({ path: `${name}/_search`, body: '{"sort":"zip"}' }, {}));

const namesSchema = z
  .record(z.string(), z.looseObject({}))
  .transform(found => Object.keys(found));

/** The indexes whose name starts with this. */
export const indexes = async (start: string): Promise<readonly string[]> =>
  namesSchema.parse(await send('GET', `${start}*`));

const place = (lon: number, lat: number): Readonly<Record<string, string>> => ({
  '-104.98': String(lon),
  '39.74': String(lat),
});

// The query of the README, asked of aliases with other names.
const withTables = (
  { path, body }: Readonly<z.output<typeof blockSchema>>,
  tables: Tables,
): z.output<typeof blockSchema> => ({
  path: PARTS.reduce(
    (text, part) =>
      text.replaceAll(
        `zipcodekit-${part}`,
        tables[part] ?? `zipcodekit-${part}`,
      ),
    path,
  ),
  body,
});

const queriesOf = (tables: Tables): Queries => ({
  async zip(zip) {
    const [found] = await search(withTables(zipQuery, tables), { 80_203: zip });
    return found === undefined ? undefined : { lon: found.lon, lat: found.lat };
  },
  async tags(zip) {
    const [found] = await search(withTables(zipQuery, tables), { 80_203: zip });
    return found?.tags;
  },
  inState: async state =>
    zipsOf(await search(withTables(stateQuery, tables), { CO: state })),
  near: async ({ lon, lat }, kilometers) =>
    zipsOf(
      await search(withTables(nearQuery, tables), {
        ...place(lon, lat),
        '5000m': `${String(kilometers * METERS)}m`,
      }),
    ),
  at: async ({ lon, lat }) =>
    zipsOf(await search(withTables(atQuery, tables), place(lon, lat))),
});

const withPassword = (password: string): string => {
  const address = new URL(url());
  address.password = password;
  return address.href;
};

const OTHER = 'my-zips';

const recordsSchema = z.object({
  hits: z.object({ hits: z.array(z.object({ _source: z.looseObject({}) })) }),
});
// The point that the index searches is no value of the record.
const WITHOUT_POINT = '_source_excludes=point';

export const target: DatabaseTarget = {
  connect: async destination => await connect(url(), destination),
  async reset() {
    for (const start of ['zipcodekit-', 'other', 'my-']) {
      for (const name of await indexes(start)) {
        await send('DELETE', name);
      }
    }
  },
  async markNewer() {
    const [name = ''] = await indexes('zipcodekit-points');
    const memory = {
      madeBy: 'zipcodekit',
      part: 'points',
      layout: 1000,
      year: 2030,
    };
    await send('PUT', `${name}/_mapping`, JSON.stringify({ _meta: memory }));
  },
  connectTo: async address => await connect(address),
  nowhere: 'http://user:secret@127.0.0.1:1',
  wrongPassword: () => withPassword('wrong'),
  records: async part =>
    recordsSchema
      .parse(
        await send(
          'GET',
          `zipcodekit-${part}/_search?size=1000&${WITHOUT_POINT}`,
        ),
      )
      .hits.hits.map(({ _source: found }) => found),
  async runPlan(steps) {
    for (const step of steps) {
      const [request = '', body] = step.split('\n');
      await send('PUT', request.replace('PUT ', ''), body);
    }
  },
  async addForeignPoints() {
    await send('PUT', 'zipcodekit-points');
    return async () => {
      const found = await indexes('zipcodekit-');
      return found.length === 1 && found[0] === 'zipcodekit-points';
    };
  },
  elsewhere: {
    destination: { tables: { points: OTHER } },
    // There is one database, and an address names none.
    url: () => undefined,
    async make() {
      await target.reset();
    },
    async remove() {
      await target.reset();
    },
    zips: async () => await zipsIn(OTHER),
  },
  refusedDestinations: [
    { database: 'geo' },
    { schema: 'geo' },
    { tables: { points: 'Zips' } },
    { tables: { points: '_zips' } },
  ].map(destination => ({ destination, code: 'not_supported' })),
  addView: undefined,
  addReference: undefined,
  cutLoad: undefined,
  lock: {
    renewedEvery: 30_000,
    async expire() {
      await send(
        'POST',
        'zipcodekit-lock/_update/load?refresh=true',
        '{ "doc": { "until": 0 } }',
      );
    },
    failNextRenewal() {
      const request = vi
        .spyOn(Client.prototype, 'update')
        .mockRejectedValueOnce(new Error('The connection broke.'));
      return () => {
        const wasTried = request.mock.calls.length === 1;
        request.mockRestore();
        return wasTried;
      };
    },
  },
  badBoundary: 'refuses 00001: ',
  queries: queriesOf({}),
  queriesOf,
};
