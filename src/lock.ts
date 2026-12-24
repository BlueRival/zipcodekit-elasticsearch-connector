// One load at a time in a cluster. Elasticsearch has no lock that ends with a connection, so
// this one runs out: the load that holds it renews it while it runs, and a load that was
// killed stops blocking others after two minutes. The clock is that of the server.

import { randomUUID } from 'node:crypto';
import { ConnectorError } from 'zipcodekit';
import type { Server } from './database.ts';
import { LOCK } from './layout.ts';

const HOLD_MS = 120_000;
const RENEW_MS = 30_000;

export interface Lock {
  /** Fails when another load has or had the lock since. */
  check(): Promise<void>;
  release(): Promise<void>;
}

const HOLD = 'ctx._source.until = ctx._now + params.hold;';
const TAKE = `if (ctx.op == 'create' || ctx._source.until < ctx._now) { ctx._source.owner = params.owner; ${HOLD} } else { ctx.op = 'none' }`;
const RENEW = `if (ctx._source.owner == params.owner) { ${HOLD} } else { ctx.op = 'none' }`;
const RELEASE =
  "ctx.op = ctx._source.owner == params.owner ? 'delete' : 'none'";

const refuse = (isFree: boolean): void => {
  if (!isFree) {
    throw new ConnectorError(
      'busy',
      'Another load into this cluster is running, or was killed less than two minutes ago. Try again when it has ended.',
    );
  }
};

export async function takeLock(server: Server): Promise<Lock> {
  const params = { owner: randomUUID(), hold: HOLD_MS };
  const change = async (source: string, orNew = false): Promise<boolean> =>
    await server.change({
      index: LOCK,
      id: 'load',
      script: { source, params },
      orNew,
    });
  refuse(await change(TAKE, true));
  // A renewal that fails is not an error yet: check() decides before the data goes live.
  const timer = setInterval(() => {
    change(RENEW).catch(() => {});
  }, RENEW_MS);
  return {
    async check() {
      refuse(await change(RENEW));
    },
    async release() {
      clearInterval(timer);
      await change(RELEASE);
    },
  };
}
