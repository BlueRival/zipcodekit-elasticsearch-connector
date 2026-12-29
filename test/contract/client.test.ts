// The client against a real Elasticsearch: the tests that the client of every database passes, then
// what the driver does not say by itself.

import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { connect } from '../../src/index.ts';
import { clientTests } from '../shared/client-tests.ts';
import { clientTarget } from './client-target.ts';
import { withUntrustedServer } from './untrusted-server.ts';

describe('the shared client tests', () => {
  for (const { name, run } of clientTests(clientTarget)) {
    it(name, run);
  }
});

describe('the client of Elasticsearch', () => {
  it('says that the certificate of the server is not trusted', async () => {
    await withUntrustedServer(async url => {
      await assert.rejects(connect({ url }), {
        code: 'unreachable',
        message: /certificate .* NODE_EXTRA_CA_CERTS/u,
      });
    });
  });
});
