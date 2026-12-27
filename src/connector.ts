// The connector of zipcodekit for Elasticsearch.

import { type Connect, ConnectorError, type Part, PARTS } from 'zipcodekit';
import { openServer } from './database.ts';
import { startLoad } from './load.ts';
import { type Lock, takeLock } from './lock.ts';
import { namesOf } from './names.ts';
import { inConsole, liveYears, missingSteps, type Place } from './structure.ts';

async function refuseUnprepared(
  place: Place,
  parts: readonly Part[],
): Promise<void> {
  if ((await missingSteps(place, parts)).length > 0) {
    throw new ConnectorError(
      'not_prepared',
      'The indexes are missing. Load without --data-only to make them.',
    );
  }
}

export const connect: Connect = async (url, destination = {}) => {
  const names = namesOf(destination);
  const server = await openServer(url);
  const place: Place = { server, names };
  const locks: Lock[] = [];
  return {
    parts: PARTS,
    tables: names.tables,
    plan: async parts =>
      (await missingSteps(place, parts)).map(step => inConsole(step)),
    prepare: async parts => {
      for (const step of await missingSteps(place, parts)) {
        await server.create(step);
      }
    },
    live: async () => await liveYears(place),
    begin: async dataset => {
      await refuseUnprepared(place, dataset.parts);
      const lock = await takeLock(server);
      locks.push(lock);
      return await startLoad(place, dataset, lock);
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
