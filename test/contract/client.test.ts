// The client against a real Elasticsearch: the tests that the client of every database passes.

import { describe, it } from 'vitest';
import { clientTests } from '../shared/client-tests.ts';
import { clientTarget } from './client-target.ts';

describe('the shared client tests', () => {
  for (const { name, run } of clientTests(clientTarget)) {
    it(name, run);
  }
});
