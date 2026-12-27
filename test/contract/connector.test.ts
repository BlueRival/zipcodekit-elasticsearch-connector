// The connector against a real Elasticsearch: the test kit of the core, then what is particular to
// Elasticsearch.

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { Client } from '@elastic/elasticsearch';
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import { z } from 'zod';
import type { Batch, Connector } from 'zipcodekit';
import { connectorTests } from 'zipcodekit/test-kit';
import { connect } from '../../src/connector.ts';
import { indexes, send, target, url, zipsIn } from './target.ts';

describe('the test kit', () => {
  for (const { name, run } of connectorTests(target)) {
    it(name, run);
  }
});

const points = (...zips: readonly string[]): Batch => ({
  part: 'points',
  records: zips.map(zip => ({ zip, lon: 0, lat: 0, landM2: 1, waterM2: 0 })),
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

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the indexes of the person', () => {
  it('are not touched when one has the name of an alias of the connector', async () => {
    await send('PUT', 'zipcodekit-points');
    await using(async connector => {
      await assert.rejects(
        connector.prepare(['points']),
        hasCode('name_taken'),
      );
    });
    assert.deepEqual(await indexes('zipcodekit-'), ['zipcodekit-points']);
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
  it.each([
    { database: 'geo' },
    { schema: 'geo' },
    { tables: { points: 'Zips' } },
    { tables: { points: '_zips' } },
  ])('is refused when Elasticsearch has no such thing: %j', async place => {
    await assert.rejects(target.connect(place), hasCode('not_supported'));
  });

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

describe('the plan', () => {
  it('does what prepare does, when a person runs it', async () => {
    await using(async connector => {
      for (const step of await connector.plan(['points', 'states'])) {
        const [request = '', body] = step.split('\n');
        await send('PUT', request.replace('PUT ', ''), body);
      }
      assert.deepEqual(await connector.plan(['points', 'states']), []);
      assert.deepEqual(await connector.live(), {});
    });
  });
});

// Makes the time of the lock run out.
const expire = async (): Promise<void> => {
  await send(
    'POST',
    'zipcodekit-lock/_update/load?refresh=true',
    '{ "doc": { "until": 0 } }',
  );
};

describe('the lock', () => {
  it('of a load that was killed runs out', async () => {
    await load('00001');
    const killed = await target.connect();
    await killed.begin({ year: YEAR, parts: ['points'] });
    await using(async connector => {
      const again = connector.begin({ year: YEAR, parts: ['points'] });
      await assert.rejects(again, hasCode('busy'));
    });
    await expire();
    await load('00002');
    assert.deepEqual(await zips(), ['00002']);
    await killed.close();
  });

  it('stops a load that lost it before its data goes live', async () => {
    await load('00001');
    const slow = await target.connect();
    const started = await slow.begin({ year: YEAR, parts: ['points'] });
    await expire();
    await load('00002');
    await assert.rejects(started.commit(), hasCode('busy'));
    await slow.close();
    assert.deepEqual(await zips(), ['00002']);
  });

  it('is renewed while a load runs', async () => {
    await load('00001');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const connector = await target.connect();
    const started = await connector.begin({ year: YEAR, parts: ['points'] });
    await expire();
    vi.advanceTimersByTime(30_000);
    await started.write(points('00002'));
    vi.useRealTimers();
    await using(async other => {
      await assert.rejects(
        other.begin({ year: YEAR, parts: ['points'] }),
        hasCode('busy'),
      );
    });
    await started.rollback();
    await connector.close();
  });

  it('may miss a renewal', async () => {
    await load('00001');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const connector = await target.connect();
    const started = await connector.begin({ year: YEAR, parts: ['points'] });
    const update = vi
      .spyOn(Client.prototype, 'update')
      .mockRejectedValueOnce(new Error('The connection broke.'));
    vi.advanceTimersByTime(30_000);
    assert.equal(update.mock.calls.length, 1);
    vi.useRealTimers();
    await started.write(points('00002'));
    await started.commit();
    await connector.close();
    assert.deepEqual(await zips(), ['00002']);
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

  it('fails on a boundary that Elasticsearch refuses, and names the ZIP', async () => {
    await using(async connector => {
      await connector.prepare(['boundaries']);
      const started = await connector.begin({
        year: YEAR,
        parts: ['boundaries'],
      });
      const line = [
        [0, 0],
        [1, 1],
        [0, 0],
      ] as const;
      const record = {
        zip: '00001',
        geometry: { type: 'MultiPolygon', coordinates: [[line]] },
      } as const;
      await assert.rejects(
        started.write({ part: 'boundaries', records: [record] }),
        /refuses 00001: /u,
      );
      await started.rollback();
    });
    assert.deepEqual(await zipsIn('zipcodekit-boundaries'), []);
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

describe('the same counties twice', () => {
  it('are there once', async () => {
    await target.reset();
    const areas = { landM2: 1, waterM2: 0 };
    const records = ['08001', '08059'].map(county => ({
      zip: '00001',
      county,
      name: 'A',
      state: 'CO',
      ...areas,
    }));
    for (const year of [2030, 2031]) {
      await using(async connector => {
        await connector.prepare(['counties']);
        const started = await connector.begin({ year, parts: ['counties'] });
        await started.write({ part: 'counties', records });
        await started.commit();
      });
    }
    assert.deepEqual(await zipsIn('zipcodekit-counties'), ['00001', '00001']);
  });
});

describe('connect', () => {
  it('says that no server answers, and never prints the address', async () => {
    await assert.rejects(
      connect('http://user:secret@127.0.0.1:1'),
      (error: Readonly<Error>) =>
        hasCode('unreachable')(error) && !error.message.includes('secret'),
    );
  });

  it('says that the server refuses the user', async () => {
    const wrong = new URL(url());
    wrong.password = 'wrong';
    await assert.rejects(connect(wrong.href), hasCode('denied'));
  });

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
