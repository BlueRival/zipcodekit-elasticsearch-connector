// The connector against a real Elasticsearch: the test kit of the core, then what is particular to
// Elasticsearch.

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { beforeEach, describe, it } from 'vitest';
import { z } from 'zod';
import type { Batch, Connector } from 'zipcodekit';
import { databaseTests } from 'zipcodekit/test-kit';
import { connect } from '../../src/connector.ts';
import { withUntrustedServer } from './untrusted-server.ts';
import { indexes, send, target, zipsIn } from './target.ts';

describe('the test kit', () => {
  for (const { name, run } of databaseTests(target)) {
    it(name, run);
  }
});

const points = (...zips: readonly string[]): Batch => ({
  part: 'points',
  records: zips.map(zip => ({
    zip,
    lon: 0,
    lat: 0,
    landM2: 1,
    waterM2: 0,
    tags: ['standard'],
  })),
});

async function using(
  work: (connector: Connector) => Promise<void>,
): Promise<void> {
  const connector = await target.connect();
  try {
    await work(connector);
  } finally {
    await connector.close();
  }
}

const YEAR = 2030;

async function load(...zips: readonly string[]): Promise<void> {
  await using(async connector => {
    await connector.prepare(['points']);
    const started = await connector.begin({ year: YEAR, parts: ['points'] });
    await started.write(points(...zips));
    await started.commit();
  });
}

const zips = async (): Promise<readonly string[]> =>
  await zipsIn('zipcodekit-points');

const hasCode =
  (code: string) =>
  (error: Readonly<Error>): boolean =>
    'code' in error && error.code === code;

beforeEach(async () => {
  await target.reset();
});

describe('the indexes of the person', () => {
  it('says that the certificate of the server is not trusted', async () => {
    await withUntrustedServer(async url => {
      await assert.rejects(connect(url), {
        code: 'unreachable',
        message: /certificate .* NODE_EXTRA_CA_CERTS/u,
      });
    });
  });

  it('are not touched when their name only starts like one of the connector', async () => {
    await send('PUT', 'zipcodekit-of-mine');
    await load('00001');
    await load('00002');
    assert.deepEqual(await zips(), ['00002']);
    assert.deepEqual(await indexes('zipcodekit-of'), ['zipcodekit-of-mine']);
  });
});

describe('the destination', () => {
  it('leaves an index alone whose name only starts like the chosen one', async () => {
    await send('PUT', 'my-zips-of-old');
    const connector = await target.connect({ tables: { points: 'my-zips' } });
    try {
      for (const zip of ['00001', '00002']) {
        await connector.prepare(['points']);
        const started = await connector.begin({
          year: YEAR,
          parts: ['points'],
        });
        await started.write(points(zip));
        await started.commit();
      }
    } finally {
      await connector.close();
    }
    assert.deepEqual(await zipsIn('my-zips'), ['00002']);
    // That one, the live one, and the one before it.
    assert.equal((await indexes('my-zips')).length, 3);
  });
});

describe('a load', () => {
  it('leaves the old data to a search that still reads it, until the next load', async () => {
    await load('00001', '00002');
    const page = await send(
      'POST',
      'zipcodekit-points/_search?scroll=1m',
      '{ "size": 1, "sort": "zip" }',
    );
    await load('00003');
    const id = z.record(z.string(), z.json()).parse(page)['_scroll_id'];
    const next = JSON.stringify({ scroll: '1m', ['scroll_id']: id });
    const found = await send('POST', '_search/scroll', next);
    assert.match(JSON.stringify(found), /00002/u);
    await load('00004');
    await assert.rejects(send('POST', '_search/scroll', next));
    assert.equal((await indexes('zipcodekit-points')).length, 2);
  });
});

// A server that gives every request this answer.
async function answering(
  body: string,
  headers: Readonly<Record<string, string>>,
  work: (address: string) => Promise<void>,
): Promise<void> {
  const server = createServer((_, response) => {
    response
      .writeHead(200, { 'content-type': 'application/json', ...headers })
      .end(body);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = z.object({ port: z.number() }).parse(server.address());
  try {
    await work(`http://127.0.0.1:${String(port)}`);
  } finally {
    server.close();
  }
}

describe('an index of version 0.4', () => {
  it('is replaced by one with the tags at the next load', async () => {
    await send(
      'PUT',
      'zipcodekit-points-old',
      JSON.stringify({
        aliases: { 'zipcodekit-points': {} },
        mappings: {
          _meta: {
            madeBy: 'zipcodekit',
            part: 'points',
            layout: 1,
            year: 2026,
          },
          dynamic: 'strict',
          properties: { zip: { type: 'keyword' } },
        },
      }),
    );
    await load('00001');
    assert.deepEqual(await target.queries.tags('00001'), ['standard']);
  });
});

describe('connect', () => {
  it('refuses a server that is not Elasticsearch 9', async () => {
    const old = '{ "version": { "number": "8.19.0" } }';
    const headers = { 'x-elastic-product': 'Elasticsearch' };
    await answering(old, headers, async address => {
      await assert.rejects(connect(address), hasCode('not_supported'));
    });
    await answering('{}', {}, async address => {
      await assert.rejects(connect(address), hasCode('not_supported'));
    });
  });
});
