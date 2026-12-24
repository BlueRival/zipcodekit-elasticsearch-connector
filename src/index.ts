// The connector of zipcodekit for Elasticsearch.

import { type Connect, ConnectorError, type Part, PARTS } from 'zipcodekit';
import { openServer, type Server } from './database.ts';
import { startLoad } from './load.ts';
import { type Lock, takeLock } from './lock.ts';
import { inConsole, liveYears, missingSteps } from './structure.ts';

async function refuseUnprepared(
  server: Server,
  parts: readonly Part[],
): Promise<void> {
  if ((await missingSteps(server, parts)).length > 0) {
    throw new ConnectorError(
      'not_prepared',
      'The indexes are missing. Load without --data-only to make them.',
    );
  }
}

export const connect: Connect = async url => {
  const server = await openServer(url);
  const locks: Lock[] = [];
  return {
    parts: PARTS,
    plan: async parts =>
      (await missingSteps(server, parts)).map(step => inConsole(step)),
    prepare: async parts => {
      for (const step of await missingSteps(server, parts)) {
        await server.create(step);
      }
    },
    live: async () => await liveYears(server),
    begin: async dataset => {
      await refuseUnprepared(server, dataset.parts);
      const lock = await takeLock(server);
      locks.push(lock);
      return await startLoad(server, dataset, lock);
    },
    close: async () => {
      // A load that was not ended does not block the next one.
      for (const lock of locks) {
        await lock.release();
      }
      await server.close();
    },
  };
};
