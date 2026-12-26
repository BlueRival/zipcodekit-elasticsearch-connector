// One load. Records go into new indexes. The commit moves the aliases of all parts to them in
// one step: a reader sees the old data or the new data. The old indexes stay until the next
// load starts, because Elasticsearch ends a search that still reads an index when it is removed.

import { randomUUID } from 'node:crypto';
import type { Dataset, Load, Part } from 'zipcodekit';
import { entriesOf, mappingsOf } from './layout.ts';
import type { Lock } from './lock.ts';
import { look, type Place } from './structure.ts';

/** Removes the indexes that no alias points at: the data before the last load, and what loads that did not end have left. */
export async function clear(place: Place): Promise<void> {
  const { found } = await look(place);
  for (const { index, isLive } of found) {
    if (!isLive) {
      await place.server.remove(index);
    }
  }
}

async function publish(
  place: Place,
  parts: readonly Part[],
  id: string,
): Promise<void> {
  const { server, names } = place;
  const { found } = await look(place);
  await server.switchTo(
    parts.map(part => ({
      alias: names.tables[part],
      index: `${names.tables[part]}-${id}`,
      old: found
        .filter(one => one.isLive && one.part === part)
        .map(({ index }) => index),
    })),
  );
}

/** Starts a load. The lock is released when it has ended either way. */
export async function startLoad(
  place: Place,
  { year, parts }: Dataset,
  lock: Lock,
): Promise<Load> {
  await clear(place);
  const { server, names } = place;
  const id = randomUUID();
  for (const part of parts) {
    await server.create({
      index: `${names.tables[part]}-${id}`,
      mappings: mappingsOf(names, part, year),
    });
  }
  return {
    async write(batch) {
      await server.write(`${names.tables[batch.part]}-${id}`, entriesOf(batch));
    },
    async commit() {
      await lock.check();
      await publish(place, parts, id);
      await lock.release();
    },
    async rollback() {
      await clear(place);
      await lock.release();
    },
  };
}
