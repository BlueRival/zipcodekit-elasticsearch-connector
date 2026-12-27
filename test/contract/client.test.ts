// The client against a real Elasticsearch: the tests that the client of every database passes, then what
// is particular to Elasticsearch.

import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'vitest';
import { connect } from '../../src/connector.ts';
import { openClient } from '../../src/index.ts';
import {
  type ClientTarget,
  clientTests,
  loadWith,
} from '../shared/client-tests.ts';
import { EVERYTHING } from '../shared/data.ts';
import { send, target, url } from './target.ts';

const clientTarget: ClientTarget = {
  open: async location => await openClient({ url: url(), ...location }),
  openNowhere: async () =>
    await openClient({ url: 'http://user:secret@127.0.0.1:1' }),
  async load(data, location) {
    await loadWith(await connect(url(), location), data);
  },
  reset: async () => {
    await target.reset();
  },
};

describe('the shared client tests', () => {
  for (const { name, run } of clientTests(clientTarget)) {
    it(name, run);
  }
});

const as = (user: string, password: string): string => {
  const address = new URL(url());
  address.username = user;
  address.password = password;
  return address.href;
};

describe('the client of Elasticsearch', () => {
  beforeEach(async () => {
    await target.reset();
    await clientTarget.load({ year: 2030, batches: EVERYTHING });
  });

  it('needs no more than the right to read', async () => {
    await send(
      'PUT',
      '_security/role/reader',
      '{ "indices": [{ "names": ["zipcodekit-*"], "privileges": ["read", "view_index_metadata"] }] }',
    );
    await send(
      'PUT',
      '_security/user/reader',
      '{ "password": "reads-only-1", "roles": ["reader"] }',
    );
    const client = await openClient({ url: as('reader', 'reads-only-1') });
    assert.deepEqual(await client.inState('WY'), ['82001', '82002']);
    await client.close();
  });

  it('says that the server refuses the user', async () => {
    await assert.rejects(openClient({ url: as('nobody', 'wrong') }), {
      code: 'denied',
    });
  });

  it('has no databases and no schemas', async () => {
    await assert.rejects(openClient({ url: url(), database: 'maps' }), {
      code: 'not_supported',
    });
  });

  it('does not take the index of another program for a loaded part', async () => {
    await target.reset();
    await send('PUT', 'zipcodekit-points', '{}');
    const client = await openClient({ url: url() });
    assert.deepEqual(await client.loaded(), {});
    await assert.rejects(client.find('80001'), { code: 'not_loaded' });
    await client.close();
  });

  it('says that the server could not answer', async () => {
    const client = await openClient({ url: url() });
    await target.reset();
    await assert.rejects(client.find('80001'), { code: 'failed' });
    await client.close();
  });
});
